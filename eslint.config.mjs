import { FlatCompat } from "@eslint/eslintrc";
import { fileURLToPath } from "node:url";

const fixtures = {
  group: ["tests", "tests/**", "**/tests", "**/tests/**", "**/fixtures/**"],
  message: "Runtime code must never import test fixtures.",
};
const serverImports = ["auth", "config", "mongodb", "services", "rate-limit", "history"].flatMap(name =>
  [`@/lib/${name}`, `@/lib/${name}.*`, `**/lib/${name}`, `**/lib/${name}.*`],
);
const compat = new FlatCompat({ baseDirectory: fileURLToPath(new URL(".", import.meta.url)) });
export default [
  { ignores: [".next/**", ".next-dev/**", "src/app/.well-known/workflow/**", "node_modules/**", "packages/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": ["error", { patterns: [fixtures] }] },
  },
  ...["ens", "web3"].map(module => ({
    files: [`src/modules/${module}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": ["error", { patterns: [fixtures, {
        group: module === "ens"
          ? ["@/modules/web3", "@/modules/web3/**", "**/web3", "**/web3/**"]
          : ["@/modules/ens", "@/modules/ens/**", "**/ens", "**/ens/**"],
        message: "ENS and Web3 must communicate through injected shared interfaces.",
      }] }],
    },
  })),
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [fixtures, {
        group: ["server-only", "node:*", "@/modules/**", "@/workflows/**", "**/modules/**", "**/workflows/**", ...serverImports],
        message: "UI must use client-safe contracts and authenticated APIs, never server implementations.",
      }] }],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [fixtures, {
        group: ["server-only", "node:*", "@/modules/**", "@/workflows/**", "@/lib/**", "**/modules/**", "**/workflows/**", "**/lib/**"],
        message: "Shared contracts must remain independent of application implementations.",
      }] }],
    },
  },
];
