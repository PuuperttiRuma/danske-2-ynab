import { describe, expect, it } from "vitest";
import { redactAccountNumbers } from "../src/redact.js";

describe("redactAccountNumbers", () => {
  it("masks a Finnish IBAN inside a bank export filename", () => {
    expect(
      redactAccountNumbers("Example-FI3480002026925635-20261201.csv"),
    ).toBe("Example-FI34…-20261201.csv");
  });

  it("keeps the date part, which is what tells statements apart", () => {
    expect(redactAccountNumbers("Statement-20261201.csv")).toBe(
      "Statement-20261201.csv",
    );
  });

  it("handles a lowercase iban", () => {
    expect(redactAccountNumbers("fi3480002026925635.csv")).toBe("fi34….csv");
  });

  it("masks a long digit run with no country prefix", () => {
    expect(redactAccountNumbers("account-1234567890123.csv")).toBe(
      "account-….csv",
    );
  });

  it("leaves ordinary text alone", () => {
    expect(redactAccountNumbers("inbox/statement.csv")).toBe(
      "inbox/statement.csv",
    );
    expect(redactAccountNumbers("line 12: expected 8 fields, got 7")).toBe(
      "line 12: expected 8 fields, got 7",
    );
  });

  it("masks a path embedded in an error message", () => {
    expect(
      redactAccountNumbers(
        "inbox/x.csv: ENOENT: open 'inbox/Example-FI3480002026925635-20261201.csv'",
      ),
    ).toBe("inbox/x.csv: ENOENT: open 'inbox/Example-FI34…-20261201.csv'");
  });

  it("handles several matches in one line", () => {
    expect(redactAccountNumbers("FI3480002026925635 and 1234567890123")).toBe(
      "FI34… and …",
    );
  });
});
