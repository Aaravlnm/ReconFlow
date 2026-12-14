import { expect, it } from "vitest";
import { csv } from "./ExportCsv";

it("quotes commas, multiline text, quotes and missing order IDs", () => {
  expect(
    csv([
      ['x,"y"', "a\nb", null],
      [0, undefined, "₹"],
    ]),
  ).toBe('"x,""y""","a\nb",""\r\n"0","","₹"\r\n');
});
it("guards formula-like text and preserves numeric signs", () => {
  expect(csv([["=1", " +2", "\t@x", "-3", -3]])).toBe(`"'=1","' +2","'\t@x","'-3","-3"\r\n`);
});
