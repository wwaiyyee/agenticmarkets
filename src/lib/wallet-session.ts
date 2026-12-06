"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount, useAccountEffect, useConfig, useSignMessage } from "wagmi";
import { getAccount } from "wagmi/actions";
import { parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { z } from "zod";
import { isSupportedWalletChain } from "./wallet-networks";
import { EvmAddressSchema, UtcIsoTimestampSchema } from "@/shared/schemas";

const SessionSchema = z.discriminatedUnion("authenticated", [
  z.object({ authenticated: z.literal(false) }),
  z.object({ authenticated: z.literal(true), address: EvmAddressSchema, chainId: z.union([z.literal(296), z.literal(11155111)]), expiresAt: UtcIsoTimestampSchema }),
]);
const ChallengeSchema = z.object({
  nonce: z.string().regex(/^[a-f0-9]{32}$/),
  message: z.string().min(1).max(2048),
  expiresAt: UtcIsoTimestampSchema,
});

async function authRequest(path: string, body?: unknown) {
  const response = await fetch(`/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin", cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("Too many sign-in attempts. Try again shortly.");
    if (response.status === 503) throw new Error("Signed login is unavailable. Check the server configuration and database connection.");
    throw new Error("Sign-in failed. Request a new signature and try again.");
  }
  return response.json() as Promise<unknown>;
}

/** Wallet connection is separate from the server's signed, expiring session. */
export function useWalletSession() {
  const account = useAccount();
  const config = useConfig();
  const { signMessageAsync } = useSignMessage();
  const queryClient = useQueryClient();
  const walletReady = account.isConnected && isSupportedWalletChain(account.chainId);
  const session = useQuery({
    queryKey: ["wallet-session", account.address?.toLowerCase(), account.chainId],
    queryFn: async () => SessionSchema.parse(await authRequest("session")),
    enabled: walletReady, retry: false, staleTime: 0, gcTime: 0,
    refetchInterval: 30_000,
  });

  function assertCurrentWallet(address: string, chainId: number) {
    const current = getAccount(config);
    if (!current.isConnected || current.chainId !== chainId || current.address?.toLowerCase() !== address.toLowerCase()) {
      throw new Error("Wallet or network changed. Sign in again with the current wallet on the selected testnet.");
    }
  }

  const signIn = useMutation({
    mutationFn: async () => {
      const address = account.address;
      const chainId = account.chainId;
      if (!address || !walletReady || !isSupportedWalletChain(chainId)) throw new Error("Connect MetaMask on Hedera Testnet or Sepolia first.");
      assertCurrentWallet(address, chainId);
      const challenge = ChallengeSchema.parse(await authRequest("nonce", { address, chainId }));
      const message = parseSiweMessage(challenge.message);
      if (!validateSiweMessage({ message, address, domain: window.location.host, nonce: challenge.nonce }) ||
        message.uri !== window.location.origin || message.chainId !== chainId ||
        message.expirationTime?.toISOString() !== challenge.expiresAt ||
        new Date(challenge.expiresAt).getTime() <= Date.now()) {
        throw new Error("The sign-in challenge does not match this wallet, site or network.");
      }
      assertCurrentWallet(address, chainId);
      const signature = await signMessageAsync({ message: challenge.message, account: address });
      assertCurrentWallet(address, chainId);
      const verified = SessionSchema.parse(await authRequest("verify", { address, chainId, nonce: challenge.nonce, signature }));
      try {
        assertCurrentWallet(address, chainId);
        if (!verified.authenticated || verified.address.toLowerCase() !== address.toLowerCase() || verified.chainId !== chainId) throw new Error("Session wallet mismatch.");
      } catch (error) {
        await authRequest("logout", {});
        throw error;
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["wallet-session"] }),
  });

  const signOut = useMutation({
    mutationFn: () => authRequest("logout", {}),
    onSuccess: () => {
      queryClient.setQueriesData({ queryKey: ["wallet-session"] }, { authenticated: false });
      signIn.reset();
    },
  });
  useAccountEffect({ onDisconnect: () => signOut.mutate() });

  const data = session.data;
  const authenticated = Boolean(walletReady && data?.authenticated &&
    data.address.toLowerCase() === account.address?.toLowerCase() &&
    data.chainId === account.chainId && new Date(data.expiresAt).getTime() > Date.now());
  const error = signIn.error ?? signOut.error ?? (walletReady ? session.error : null);
  return {
    authenticated, walletReady,
    address: authenticated ? account.address : undefined,
    checking: walletReady && session.isPending,
    pending: signIn.isPending || signOut.isPending,
    error: error ? (error instanceof Error ? error.message : "Signed login is unavailable.") : null,
    signIn: () => signIn.mutate(), signOut: () => signOut.mutate(),
  };
}
