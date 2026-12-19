import { expect, test } from "bun:test";
import { cleanDialogue } from "../src/voice.js";

test("speaker labels and stage directions never become dialogue", () => {
  expect(cleanDialogue('*Checks the door*\nEleanor Voss: "He left on Tuesday. Ask James if you like."', "Eleanor Voss"))
    .toBe("He left on Tuesday. Ask James if you like.");
});

test("a plain answer keeps its ordinary words and punctuation", () => {
  expect(cleanDialogue("Let me see. I might have the key (unless Ida took it)."))
    .toBe("Let me see. I might have the key (unless Ida took it).");
  expect(cleanDialogue("I understand. No, I was at work.")).toBe("No, I was at work.");
});
