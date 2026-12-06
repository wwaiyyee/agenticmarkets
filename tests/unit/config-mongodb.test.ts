import { describe, expect, it, vi } from "vitest";
import { getIntegrationReadiness, loadServerConfig, requireAuthConfig, requireDatabaseConfig } from "@/lib/config";
import { ConfigError, ServiceUnavailableError } from "@/lib/errors";
import { COLLECTION_INDEXES, COLLECTIONS, ensureDatabaseIndexes } from "@/lib/mongodb";

describe("BASE-01 server config and MongoDB setup", () => {
  it("defaults execution flags to false and reports unconfigured services honestly", () => {
    const config = loadServerConfig({});
    expect(config.MONGODB_DATABASE).toBe("aura");
    expect(config.PREDICTION_WINDOW_SECONDS).toBe(1800);
    expect(config.ENABLE_TESTNET_EXECUTION).toBe(false);
    expect(config.ENABLE_AUTONOMOUS_EXECUTION).toBe(false);
    expect(config.ENABLE_DEMO_REVIEW_OVERRIDE).toBe(false);

    const readiness = getIntegrationReadiness(config);
    expect(readiness).toEqual({
      database: false,
      auth: false,
      ai: false,
      ens: false,
      uniswap: false,
      hederaHcs: false,
      saucerswap: false,
      testnetExecutionEnabled: false,
      autonomousExecutionEnabled: false,
    });

    expect(() => requireDatabaseConfig(config)).toThrow(ServiceUnavailableError);
    expect(() => requireAuthConfig(config)).toThrow(ServiceUnavailableError);
  });

  it("rejects non-strict boolean flags, invalid origins, and short AUTH_SECRET", () => {
    expect(() => loadServerConfig({ ENABLE_TESTNET_EXECUTION: "1" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ ENABLE_AUTONOMOUS_EXECUTION: "yes" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ PREDICTION_WINDOW_SECONDS: "0" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ AUTH_SECRET: "too-short" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ APP_ORIGIN: "not-a-url" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ APP_ORIGIN: "https://user:password@example.com" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ NODE_ENV: "production", APP_ORIGIN: "http://example.com" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ PREDICTION_WINDOW_SECONDS: "9".repeat(400) })).toThrow(ConfigError);
    expect(() => loadServerConfig({ ENABLE_AUTONOMOUS_EXECUTION: "true" })).toThrow(ConfigError);
    expect(() => loadServerConfig({ ENABLE_DEMO_REVIEW_OVERRIDE: "true" })).toThrow(ConfigError);
    expect(loadServerConfig({ ENABLE_TESTNET_EXECUTION: "true", ENABLE_DEMO_REVIEW_OVERRIDE: "true" }).ENABLE_DEMO_REVIEW_OVERRIDE).toBe(true);
    try {
      loadServerConfig({ ENABLE_TESTNET_EXECUTION: "sensitive-value" });
    } catch (error) {
      expect(String(error)).not.toContain("sensitive-value");
    }
  });

  it("normalizes valid APP_ORIGIN and defines indexes for every core collection", async () => {
    const config = loadServerConfig({
      MONGODB_URI: "mongodb://localhost:27017",
      AUTH_SECRET: "a".repeat(32),
      APP_ORIGIN: "https://aura.example.com/some/path",
      ENABLE_TESTNET_EXECUTION: "true",
    });
    expect(requireDatabaseConfig(config)).toEqual({ uri: "mongodb://localhost:27017", database: "aura" });
    expect(requireAuthConfig(config)).toEqual({ secret: "a".repeat(32), appOrigin: "https://aura.example.com" });
    expect(config.ENABLE_TESTNET_EXECUTION).toBe(true);

    const createIndexes = vi.fn().mockResolvedValue([]);
    const fakeDb = { collection: vi.fn(() => ({ createIndexes })) } as unknown as Parameters<
      typeof ensureDatabaseIndexes
    >[0];
    await ensureDatabaseIndexes(fakeDb);
    expect(createIndexes).toHaveBeenCalledTimes(Object.keys(COLLECTIONS).length);
    expect(COLLECTION_INDEXES.auth_nonces.some(index => index.expireAfterSeconds === 0)).toBe(true);
    expect(COLLECTION_INDEXES.sessions.some(index => index.expireAfterSeconds === 0)).toBe(true);
  });
});
