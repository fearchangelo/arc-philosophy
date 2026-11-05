import { describe, expect, it } from "vitest";
import { firstNameLastInitial, initials } from "./initials";

describe("initials", () => {
  it("takes the first and last initials, or a placeholder when there are none", () => {
    expect(initials("Alex Example")).toBe("AE");
    expect(initials("  Ana   Maria  Souza ")).toBe("AS");
    expect(initials("Plato")).toBe("P");
    expect(initials("+447700900000")).toBe("?");
    expect(initials("")).toBe("?");
  });
});

describe("firstNameLastInitial", () => {
  it("keeps the first name and only the last initial", () => {
    expect(firstNameLastInitial("Alex Example")).toBe("Alex E.");
    expect(firstNameLastInitial("Ana Maria de Souza")).toBe("Ana S.");
    expect(firstNameLastInitial("Plato")).toBe("Plato");
  });
});
