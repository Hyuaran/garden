import { expect, it } from "vitest";
import { personName } from "./person-name";
it("姓と名の間を半角スペース1つにする", () => {
  expect(personName("東海林　美琴")).toBe("東海林 美琴");
  expect(personName(" 高木　　麟心愛 ")).toBe("高木 麟心愛");
  expect(personName(null)).toBe("");
});
