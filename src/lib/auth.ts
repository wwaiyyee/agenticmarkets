import "server-only";
import { isSupportedWalletChain } from "./wallet-networks";
import { createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAddress, verifyMessage } from "viem";
import { z } from "zod";
import { loadServerConfig, requireAuthConfig } from "./config";
import { ServiceUnavailableError } from "./errors";
import { COLLECTIONS, getCollection } from "./mongodb";
import { mongoRateLimiter, type RateLimiter } from "./rate-limit";
import { sha256Hex } from "@/shared/canonical";
import { EvmAddressSchema, HexSignatureSchema } from "@/shared/schemas";

function authJson(body: unknown, init: ResponseInit = {}): NextResponse {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(body, { ...init, headers });
}

export const SESSION_COOKIE_NAME = "aura_session";
export const LOGIN_CHAIN_ID = 296 as const;
const NONCE_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export type AuthNonceRecord = {
  nonceDigest: string;
  address: string;
  chainId: number;
  domain: string;
  uri: string;
  issuedAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
};

export type AuthSessionRecord = {
  sessionTokenDigest: string;
  address: string;
  chainId: number;
  createdAt: Date;
  expiresAt: Date;
};

export interface AuthStore {
  createNonce(record: AuthNonceRecord): Promise<void>;
  consumeNonce(params: {
    nonceDigest: string;
    address: string;
    chainId: number;
    now: Date;
  }): Promise<AuthNonceRecord | null>;
  createSession(record: AuthSessionRecord): Promise<void>;
  findActiveSession(sessionTokenDigest: string, now: Date): Promise<AuthSessionRecord | null>;
  deleteSession(sessionTokenDigest: string): Promise<void>;
}

export const mongoAuthStore: AuthStore = {
  async createNonce(record) {
    const col = await getCollection<AuthNonceRecord>(COLLECTIONS.authNonces);
    await col.insertOne(record);
  },
  async consumeNonce({ nonceDigest, address, chainId, now }) {
    const col = await getCollection<AuthNonceRecord>(COLLECTIONS.authNonces);
    return col.findOneAndUpdate(
      {
        nonceDigest,
        address,
        chainId,
        consumedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { consumedAt: now } },
      { returnDocument: "before" },
    );
  },
  async createSession(record) {
    const col = await getCollection<AuthSessionRecord>(COLLECTIONS.sessions);
    await col.insertOne(record);
  },
  async findActiveSession(sessionTokenDigest, now) {
    const col = await getCollection<AuthSessionRecord>(COLLECTIONS.sessions);
    return col.findOne({ sessionTokenDigest, expiresAt: { $gt: now } });
  },
  async deleteSession(sessionTokenDigest) {
    const col = await getCollection<AuthSessionRecord>(COLLECTIONS.sessions);
    await col.deleteOne({ sessionTokenDigest });
  },
};

export const NonceRequestSchema = z.object({
  address: EvmAddressSchema,
  chainId: z.number().int().positive(),
});

export const VerifyRequestSchema = z.object({
  address: EvmAddressSchema,
  chainId: z.number().int().positive(),
  nonce: z.string().regex(/^[a-f0-9]{32}$/, "Invalid nonce format"),
  signature: HexSignatureSchema,
});

export function buildLoginMessage(params: {
  domain: string;
  address: string;
  uri: string;
  chainId: number;
  nonce: string;
  issuedAt: Date;
  expiresAt: Date;
}): string {
  const checksumAddress = getAddress(params.address);
  return [
    `${params.domain} wants you to sign in with your Ethereum account:`,
    checksumAddress,
    "",
    "Sign in to AURA on Hedera Testnet. This signature does not authorize any transaction.",
    "",
    `URI: ${params.uri}`,
    "Version: 1",
    `Chain ID: ${params.chainId}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt.toISOString()}`,
    `Expiration Time: ${params.expiresAt.toISOString()}`,
  ].join("\n");
}

function hashSessionToken(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

function assertValidMutationOrigin(request: Request, expectedOrigin: string): void {
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    throw new OriginError("Missing Origin header.");
  }
  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    throw new OriginError("Malformed Origin header.");
  }
  if (parsedOrigin !== expectedOrigin) {
    throw new OriginError("Origin mismatch.");
  }
}

class OriginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OriginError";
  }
}

function extractSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === SESSION_COOKIE_NAME) {
      const value = rest.join("=").trim();
      return /^[a-f0-9]{64}$/.test(value) ? value : null;
    }
  }
  return null;
}

export type AuthDependencies = {
  store?: AuthStore;
  limiter?: RateLimiter;
  now?: () => Date;
  env?: Record<string, string | undefined>;
};

export function createAuthHandlers(deps: AuthDependencies = {}) {
  const store = deps.store ?? mongoAuthStore;
  const limiter = deps.limiter ?? mongoRateLimiter;
  const getNow = deps.now ?? (() => new Date());
  const getAuthConfig = () => requireAuthConfig(loadServerConfig(deps.env));

  async function limit(action: string, subject?: string): Promise<NextResponse | null> {
    // A global cap also bounds requests using arbitrary addresses. Do not trust client IP headers.
    const buckets = [{ key: `auth:${action}:global`, max: 120 }];
    if (subject) buckets.push({ key: `auth:${action}:${subject}`, max: 10 });
    for (const { key, max } of buckets) {
      const result = await limiter.consume(key, max, 60_000, getNow());
      if (!result.allowed) {
        return authJson({ error: "Too many authentication requests. Try again shortly." }, {
          status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) },
        });
      }
    }
    return null;
  }

  return {
    async handleNonce(request: Request): Promise<NextResponse> {
      try {
        const { appOrigin } = getAuthConfig();
        assertValidMutationOrigin(request, appOrigin);

        const rawBody = await request.json().catch(() => null);
        const parsed = NonceRequestSchema.safeParse(rawBody);
        if (!parsed.success) {
          return authJson({ error: "Invalid nonce request." }, { status: 400 });
        }
        if (!isSupportedWalletChain(parsed.data.chainId)) {
          return authJson(
            { error: "Wallet login requires Hedera Testnet or Ethereum Sepolia." },
            { status: 400 },
          );
        }

        const limited = await limit("nonce", parsed.data.address.toLowerCase());
        if (limited) return limited;

        const now = getNow();
        const expiresAt = new Date(now.getTime() + NONCE_TTL_MS);
        const nonce = randomBytes(16).toString("hex");
        const domain = new URL(appOrigin).host;
        const normalizedAddress = parsed.data.address.toLowerCase();

        await store.createNonce({
          nonceDigest: sha256Hex(nonce),
          address: normalizedAddress,
          chainId: parsed.data.chainId,
          domain,
          uri: appOrigin,
          issuedAt: now,
          expiresAt,
          consumedAt: null,
        });

        const message = buildLoginMessage({
          domain,
          address: parsed.data.address,
          uri: appOrigin,
          chainId: parsed.data.chainId,
          nonce,
          issuedAt: now,
          expiresAt,
        });

        return authJson({ nonce, message, expiresAt: expiresAt.toISOString() }, { status: 200 });
      } catch (error) {
        if (error instanceof OriginError) {
          return authJson({ error: error.message }, { status: 403 });
        }
        if (error instanceof ServiceUnavailableError) {
          return authJson({ error: error.message }, { status: 503 });
        }
        return authJson({ error: "Unable to issue login nonce." }, { status: 503 });
      }
    },

    async handleVerify(request: Request): Promise<NextResponse> {
      try {
        const { secret, appOrigin } = getAuthConfig();
        assertValidMutationOrigin(request, appOrigin);

        const rawBody = await request.json().catch(() => null);
        const parsed = VerifyRequestSchema.safeParse(rawBody);
        if (!parsed.success) {
          return authJson({ error: "Invalid verification payload." }, { status: 400 });
        }
        if (!isSupportedWalletChain(parsed.data.chainId)) {
          return authJson(
            { error: "Wallet login requires Hedera Testnet or Ethereum Sepolia." },
            { status: 400 },
          );
        }

        const limited = await limit("verify", parsed.data.address.toLowerCase());
        if (limited) return limited;

        const now = getNow();
        const normalizedAddress = parsed.data.address.toLowerCase();
        const nonceRecord = await store.consumeNonce({
          nonceDigest: sha256Hex(parsed.data.nonce),
          address: normalizedAddress,
          chainId: parsed.data.chainId,
          now,
        });

        if (!nonceRecord) {
          return authJson({ error: "Invalid, expired, or already used nonce." }, { status: 401 });
        }

        const expectedDomain = new URL(appOrigin).host;
        if (nonceRecord.domain !== expectedDomain || nonceRecord.uri !== appOrigin) {
          return authJson({ error: "Nonce domain or URI mismatch." }, { status: 401 });
        }

        const expectedMessage = buildLoginMessage({
          domain: nonceRecord.domain,
          address: nonceRecord.address,
          uri: nonceRecord.uri,
          chainId: nonceRecord.chainId,
          nonce: parsed.data.nonce,
          issuedAt: nonceRecord.issuedAt,
          expiresAt: nonceRecord.expiresAt,
        });

        const validSignature = await verifyMessage({
          address: getAddress(parsed.data.address),
          message: expectedMessage,
          signature: parsed.data.signature as `0x${string}`,
        }).catch(() => false);

        if (!validSignature) {
          return authJson({ error: "Invalid wallet signature." }, { status: 401 });
        }

        const sessionToken = randomBytes(32).toString("hex");
        const sessionExpiresAt = new Date(now.getTime() + SESSION_TTL_MS);
        await store.createSession({
          sessionTokenDigest: hashSessionToken(sessionToken, secret),
          address: normalizedAddress,
          chainId: parsed.data.chainId,
          createdAt: now,
          expiresAt: sessionExpiresAt,
        });

        const response = authJson(
          {
            authenticated: true,
            address: getAddress(normalizedAddress),
            chainId: parsed.data.chainId,
            expiresAt: sessionExpiresAt.toISOString(),
          },
          { status: 200 },
        );

        response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: appOrigin.startsWith("https://"),
          path: "/",
          expires: sessionExpiresAt,
        });

        return response;
      } catch (error) {
        if (error instanceof OriginError) {
          return authJson({ error: error.message }, { status: 403 });
        }
        if (error instanceof ServiceUnavailableError) {
          return authJson({ error: error.message }, { status: 503 });
        }
        return authJson({ error: "Unable to verify wallet signature." }, { status: 503 });
      }
    },

    async handleLogout(request: Request): Promise<NextResponse> {
      try {
        const { secret, appOrigin } = getAuthConfig();
        assertValidMutationOrigin(request, appOrigin);
        const limited = await limit("logout");
        if (limited) return limited;

        const token = extractSessionTokenFromRequest(request);
        if (token) {
          await store.deleteSession(hashSessionToken(token, secret));
        }

        const response = authJson({ authenticated: false }, { status: 200 });
        response.cookies.set(SESSION_COOKIE_NAME, "", {
          httpOnly: true,
          sameSite: "lax",
          secure: appOrigin.startsWith("https://"),
          path: "/",
          maxAge: 0,
        });
        return response;
      } catch (error) {
        if (error instanceof OriginError) {
          return authJson({ error: error.message }, { status: 403 });
        }
        if (error instanceof ServiceUnavailableError) {
          return authJson({ error: error.message }, { status: 503 });
        }
        return authJson({ error: "Unable to log out." }, { status: 503 });
      }
    },

    async getSessionFromRequest(request: Request): Promise<{ address: string; chainId: number; expiresAt: string } | null> {
      const { secret } = getAuthConfig();
      const token = extractSessionTokenFromRequest(request);
      if (!token) return null;
      const session = await store.findActiveSession(hashSessionToken(token, secret), getNow());
      if (!session || !isSupportedWalletChain(session.chainId)) return null;
      return {
        address: getAddress(session.address),
        chainId: session.chainId,
        expiresAt: session.expiresAt.toISOString(),
      };
    },

    async handleSession(request: Request): Promise<NextResponse> {
      try {
        const session = await this.getSessionFromRequest(request);
        if (!session) {
          return authJson({ authenticated: false }, { status: 200 });
        }
        return authJson({ authenticated: true, ...session }, { status: 200 });
      } catch (error) {
        if (error instanceof ServiceUnavailableError) {
          return authJson({ authenticated: false, error: error.message }, { status: 503 });
        }
        return authJson({ authenticated: false, error: "Session check unavailable." }, { status: 503 });
      }
    },
  };
}

export async function getAuthenticatedSession(): Promise<{ address: string; chainId: number; expiresAt: string } | null> {
  const { secret } = requireAuthConfig(loadServerConfig());
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await mongoAuthStore.findActiveSession(hashSessionToken(token, secret), new Date());
  if (!session || !isSupportedWalletChain(session.chainId)) return null;
  return {
    address: getAddress(session.address),
    chainId: session.chainId,
    expiresAt: session.expiresAt.toISOString(),
  };
}
