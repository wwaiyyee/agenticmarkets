import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();
async function violations(filePath: string, specifier: string) {
  const [result] = await eslint.lintText(`import "${specifier}";`, { filePath });
  return result.messages.filter(message => message.ruleId === "no-restricted-imports");
}

describe("foundation module boundaries", () => {
  it("blocks runtime imports from fixtures while allowing test files to use them", async () => {
    expect(await violations("src/lib/example.ts", "../../tests/fixtures/contracts")).toHaveLength(1);
    expect(await violations("tests/unit/example.test.ts", "../fixtures/contracts")).toHaveLength(0);
  });
  it("blocks direct ENS and Web3 dependencies, including relative imports", async () => {
    expect(await violations("src/modules/ens/service.ts", "@/modules/web3/service")).toHaveLength(1);
    expect(await violations("src/modules/web3/service.ts", "../ens/service")).toHaveLength(1);
    expect(await violations("src/modules/ens/service.ts", "./resolver")).toHaveLength(0);
    expect(await violations("src/modules/ens/service.ts", "@/modules/ens/resolver")).toHaveLength(0);
    expect(await violations("src/modules/web3/service.ts", "@/shared/interfaces")).toHaveLength(0);
  });
  it("blocks server dependencies in components without blocking wallet session helpers", async () => {
    expect(await violations("src/components/Example.tsx", "@/lib/auth")).toHaveLength(1);
    expect(await violations("src/components/Example.tsx", "../lib/services")).toHaveLength(1);
    expect(await violations("src/components/Example.tsx", "@/lib/wallet-session")).toHaveLength(0);
  });
  it("keeps shared contracts independent of runtime modules", async () => {
    expect(await violations("src/shared/interfaces.ts", "@/modules/ai/graph")).toHaveLength(1);
    expect(await violations("src/shared/interfaces.ts", "./types")).toHaveLength(0);
  });
});
