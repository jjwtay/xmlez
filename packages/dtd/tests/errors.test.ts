import { describe, expect, it } from "vitest";

import { errorOf } from "./helpers.js";

/** Each DTD starts at line 2, column 3 with what is wrong. */
const CASES: readonly (readonly [wrong: string, message: string])[] = [
  ["<!ELEMENT a (%b;)>", "Parameter entity %b; is not declared"],
  ["%b;", "Parameter entity %b; is not declared"],
  ["% b", 'Expected a declaration, found "% b"'],
  ["<!ELEMENT z EMPTY>", "Element z is declared twice"],
  ["<!ELEMENT a>", "Element a has no content model"],
  ["<!ELEMENT a (b,c|d)>", 'The content model of a cannot be read: "(b,c|d)"'],
  ["<!ELEMENT a (b>", 'The content model of a cannot be read: "(b"'],
  ["<!ELEMENT a (b,)>", 'The content model of a cannot be read: "(b,)"'],
  ["<!ELEMENT a ()>", 'The content model of a cannot be read: "()"'],
  ["<!ELEMENT a b>", 'The content model of a cannot be read: "b"'],
  ["<!ELEMENT a (b) c>", 'The content model of a cannot be read: "(b) c"'],
  ["<!ELEMENT a (1b)>", 'The content model of a cannot be read: "(1b)"'],
  ["<!ELEMENT a (b &amp; c)>", 'The content model of a cannot be read: "(b &amp; c)"'],
  ["<!ELEMENT a - O (b)>", 'The content model of a cannot be read: "- O (b)"'],
  ["<!ELEMENT a (#PCDATA | b)>", 'The content model of a cannot be read: "(#PCDATA | b)"'],
  ["<!ELEMENT a (b | #PCDATA)*>", 'The content model of a cannot be read: "(b | #PCDATA)*"'],
  ["<!ELEMENT a (#PCDATA, b)*>", 'The content model of a cannot be read: "(#PCDATA, b)*"'],
  ["<!ELEMENT (a|b) EMPTY>", 'Expected the name of an element, found "(a|b)"'],
  ["<!ELEMENT a:b:c EMPTY>", 'Expected the name of an element, found "a:b:c"'],
  ["<!ELEMENT a (b)", "The declaration does not end"],
  ["<!-- a", "No --> found"],
  ["<?a", "No ?> found"],
  ["<!ATTLIST z b FOO #IMPLIED>", 'An attribute of z cannot be read: "b FOO #IMPLIED"'],
  ["<!ATTLIST z b CDATA>", 'An attribute of z cannot be read: "b CDATA"'],
  ["<!ATTLIST z b (x y) #IMPLIED>", 'An attribute of z cannot be read: "b (x y) #IMPLIED"'],
  ["<!ATTLIST z 1 CDATA #IMPLIED>", 'An attribute of z cannot be read: "1 CDATA #IMPLIED"'],
  ['<!ATTLIST z b CDATA "&c;">', "Entity &c; is not declared"],
  ['<!ATTLIST z b CDATA "&self;">', "Entity &self; refers to itself"],
  ['<!ATTLIST z b CDATA "&#x110000;">', "&#x110000; is not a character"],
  ["<!ENTITY a>", "The declaration of an entity cannot be read"],
  ["<![FOO[ ]]>", 'Expected INCLUDE or IGNORE, found "FOO"'],
  ["<![INCLUDE[ <!ELEMENT a EMPTY>", "No ]]> found"],
  ["<![IGNORE[ <![ ]]>", "No ]]> found"],
  ["]]>", "Unexpected ]]>"],
  ["hello", 'Expected a declaration, found "hello"'],
  ["<!DOCTYPE a>", "Unknown declaration <!DOCTYPE"],
  ["<!element a EMPTY>", "Unknown declaration <!element"],
  ["<a/>", 'Expected a declaration, found "<a/>"'],
];

describe("errors", () => {
  it.each(CASES)("%s", async (wrong, message) => {
    const error = await errorOf(`<!ELEMENT z EMPTY><!ENTITY self "&self;">\n  ${wrong}`);
    expect(error.message).toBe(`${message} (main.dtd, line 2, column 3)`);
    expect(error).toMatchObject({ name: "DtdError", location: "main.dtd", line: 2, column: 3 });
  });

  it("are placed in the file they are in", async () => {
    const error = await errorOf({
      "main.dtd": '<!ENTITY % m SYSTEM "m.mod">\n\n%m;',
      "m.mod": "\n <!ELEMENT a>",
    });
    expect(error).toMatchObject({ location: "m.mod", line: 2, column: 2 });
  });

  it("are placed at the reference for text of an entity", async () => {
    const error = await errorOf('<!ENTITY % m "\n\n\n<!ELEMENT a>">\n %m;');
    expect(error).toMatchObject({ location: "main.dtd", line: 5, column: 2 });
  });

  it("say which file cannot be loaded, and what refers to it", async () => {
    const error = await errorOf('<!ENTITY % m SYSTEM "m.mod">\n%m;');
    expect(error.message).toBe('Could not load "m.mod": no such file (main.dtd, line 2, column 1)');
  });

  it("are given for a content model that is nested too deep", async () => {
    const deep = `<!ELEMENT a ${"(".repeat(100_000)}b${")".repeat(100_000)}>`;
    expect((await errorOf(deep)).message).toContain("The content model of a cannot be read");
  });
});
