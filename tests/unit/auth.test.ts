import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import {
  createAuthHandlers,
  LOGIN_CHAIN_ID,
  SESSION_COOKIE_NAME,
  type AuthNonceRecord,
  type AuthSessionRecord,
  type AuthStore,
} from "@/lib/auth";

const TEST_ORIGIN = "http://localhost:3000";
const TEST_ENV = {
  MONGODB_URI: "mongodb://localhost:27017",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  APP_ORIGIN: TEST_ORIGIN,
};

function createMemoryAuthStore(): AuthStore {
  const nonces = new Map<string, AuthNonceRecord>();
  const sessions = new Map<string, AuthSessionRecord>();

  return {
    async createNonce(record) {
      nonces.set(record.nonceDigest, record);
    },
    async consumeNonce({ nonceDigest, address, chainId, now }) {
      const existing = nonces.get(nonceDigest);
      if (
        !existing ||
        existing.address !== address ||
        existing.chainId !== chainId ||
        existing.consumedAt !== null ||
        existing.expiresAt <= now
      ) {
        return null;
      }
      const snapshot = { ...existing };
      existing.consumedAt = now;
      return snapshot;
    },
    async createSession(record) {
      sessions.set(record.sessionTokenDigest, record);
    },
    async findActiveSession(sessionTokenDigest, now) {
      const session = sessions.get(sessionTokenDigest);
      if (!session || session.expiresAt <= now) return null;
      return session;
    },
    async deleteSession(sessionTokenDigest) {
      sessions.delete(sessionTokenDigest);
    },
  };
}

function extractSessionCookie(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing set-cookie header");
  const match = new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`).exec(setCookie);
  if (!match?.[1]) throw new Error("Missing session cookie token");
  return `${SESSION_COOKIE_NAME}=${match[1]}`;
}

describe("BASE-01 wallet nonce/signature authentication", () => {
  const account = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
  const otherAccount = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");

  it("issues a nonce, verifies signature, manages session, rejects replay, and logs out", async () => {
    let clock = new Date("2026-12-05T10:00:00.000Z");
    const handlers = createAuthHandlers({
      store: createMemoryAuthStore(),
      now: () => clock,
      env: TEST_ENV,
    });

    const nonceRes = await handlers.handleNonce(
      new Request(`${TEST_ORIGIN}/api/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID }),
      }),
    );
    expect(nonceRes.status).toBe(200);
    const { nonce, message } = (await nonceRes.json()) as { nonce: string; message: string };
    expect(message).toContain(`Chain ID: ${LOGIN_CHAIN_ID}`);
    expect(message).toContain(`Nonce: ${nonce}`);

    const signature = await account.signMessage({ message });
    const verifyRes = await handlers.handleVerify(
      new Request(`${TEST_ORIGIN}/api/auth/verify`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID, nonce, signature }),
      }),
    );
    expect(verifyRes.status).toBe(200);
    const verifyBody = (await verifyRes.json()) as { authenticated: boolean; address: string };
    expect(verifyBody.authenticated).toBe(true);
    expect(verifyBody.address).toBe(account.address);

    const cookieHeader = extractSessionCookie(verifyRes);
    const sessionRes = await handlers.handleSession(
      new Request(`${TEST_ORIGIN}/api/auth/session`, {
        method: "GET",
        headers: { cookie: cookieHeader },
      }),
    );
    expect(sessionRes.status).toBe(200);
    expect(await sessionRes.json()).toMatchObject({ authenticated: true, address: account.address, chainId: 296 });

    // Nonce replay must be rejected.
    const replayRes = await handlers.handleVerify(
      new Request(`${TEST_ORIGIN}/api/auth/verify`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID, nonce, signature }),
      }),
    );
    expect(replayRes.status).toBe(401);

    // Logout clears session.
    const logoutRes = await handlers.handleLogout(
      new Request(`${TEST_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: TEST_ORIGIN, cookie: cookieHeader },
      }),
    );
    expect(logoutRes.status).toBe(200);

    const afterLogoutRes = await handlers.handleSession(
      new Request(`${TEST_ORIGIN}/api/auth/session`, {
        method: "GET",
        headers: { cookie: cookieHeader },
      }),
    );
    expect(await afterLogoutRes.json()).toEqual({ authenticated: false });

    // Expiry check.
    clock = new Date("2026-12-05T10:10:00.000Z");
    expect(afterLogoutRes.status).toBe(200);
  });

  it("rejects wrong origin, wrong chain, wrong signer, expired nonce, and unconfigured auth", async () => {
    let clock = new Date("2026-12-05T10:00:00.000Z");
    const handlers = createAuthHandlers({
      store: createMemoryAuthStore(),
      now: () => clock,
      env: TEST_ENV,
    });

    const wrongOriginRes = await handlers.handleNonce(
      new Request(`${TEST_ORIGIN}/api/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID }),
      }),
    );
    expect(wrongOriginRes.status).toBe(403);

    const wrongChainRes = await handlers.handleNonce(
      new Request(`${TEST_ORIGIN}/api/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: 1 }),
      }),
    );
    expect(wrongChainRes.status).toBe(400);

    const nonceRes = await handlers.handleNonce(
      new Request(`${TEST_ORIGIN}/api/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID }),
      }),
    );
    const { nonce, message } = (await nonceRes.json()) as { nonce: string; message: string };
    const wrongSig = await otherAccount.signMessage({ message });

    const wrongSignerRes = await handlers.handleVerify(
      new Request(`${TEST_ORIGIN}/api/auth/verify`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID, nonce, signature: wrongSig }),
      }),
    );
    expect(wrongSignerRes.status).toBe(401);

    // Expired nonce.
    const nonceRes2 = await handlers.handleNonce(
      new Request(`${TEST_ORIGIN}/api/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID }),
      }),
    );
    const second = (await nonceRes2.json()) as { nonce: string; message: string };
    const validSig2 = await account.signMessage({ message: second.message });
    clock = new Date("2026-12-05T10:06:00.000Z");

    const expiredRes = await handlers.handleVerify(
      new Request(`${TEST_ORIGIN}/api/auth/verify`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID, nonce: second.nonce, signature: validSig2 }),
      }),
    );
    expect(expiredRes.status).toBe(401);

    // Unconfigured auth fails closed with 503.
    const unconfigured = createAuthHandlers({ store: createMemoryAuthStore(), env: {} });
    const unconfiguredRes = await unconfigured.handleNonce(
      new Request(`${TEST_ORIGIN}/api/auth/nonce`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN },
        body: JSON.stringify({ address: account.address, chainId: LOGIN_CHAIN_ID }),
      }),
    );
    expect(unconfiguredRes.status).toBe(503);
  });
});
