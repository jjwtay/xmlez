import { describe, expect, it } from "vitest";

import { dtdToXsd } from "@xmlez/dtd";

import { errorOf, schemaOf } from "./helpers.js";

const B_AND_C = "<!ELEMENT b EMPTY><!ELEMENT c EMPTY>";

/** A DTD that says the same without entities or sections. */
async function expectSame(dtd: Parameters<typeof schemaOf>[0], plain: string): Promise<void> {
  const expected = await schemaOf(plain);
  expect(expected).not.toBe("");
  expect(await schemaOf(dtd)).toBe(expected);
}

const loadedFrom = async (main: string): Promise<readonly string[]> => {
  const loaded: string[] = [];
  await dtdToXsd(main, {
    load: (location) => {
      loaded.push(location);
      return location === main
        ? '<!ENTITY % a SYSTEM "../x.mod"><!ENTITY % b SYSTEM "http://b.example/y.mod"><!ENTITY % c SYSTEM "/z.mod">%a;%b;%c;'
        : "";
    },
  });
  return loaded.slice(1);
};

describe("parameter entities", () => {
  it("are resolved in content models, attribute lists and names", async () => {
    await expectSame(
      `<!ENTITY % inline "b | c"><!ENTITY % many "(%inline;)*"><!ENTITY % n "a">
<!ENTITY % common "x CDATA #IMPLIED y (p|q) 'p'">
<!ELEMENT %n; (b, %many;)>${B_AND_C}<!ATTLIST a %common; z ID #IMPLIED>`,
      `<!ELEMENT a (b, (b | c)*)>${B_AND_C}
<!ATTLIST a x CDATA #IMPLIED y (p|q) "p" z ID #IMPLIED>`,
    );
  });

  it("can be empty, to add to a content model", async () => {
    await expectSame('<!ENTITY % more ""><!ELEMENT a (#PCDATA %more;)*>', "<!ELEMENT a (#PCDATA)>");
  });

  it("can hold whole declarations", async () => {
    await expectSame(
      `<!ENTITY % all "<!ELEMENT a (b?)> <!-- x --> ${B_AND_C}">\n%all;`,
      `<!ELEMENT a (b?)>${B_AND_C}`,
    );
  });

  it("are read from other files, relative to the file that names them", async () => {
    await expectSame(
      {
        "main.dtd": `<!ENTITY % m PUBLIC "-//X//Y" "parts/model.mod">%m;`,
        "parts/model.mod": `<?xml version="1.0" encoding="UTF-8"?>
<!ENTITY % names SYSTEM "../names.ent"><!ELEMENT a (%names;)>${B_AND_C}`,
        "names.ent": "\uFEFF<?xml encoding='UTF-8'?>b,\r\n c",
      },
      `<!ELEMENT a (b, c)>${B_AND_C}`,
    );
  });

  it("are not loaded when nothing refers to them", async () => {
    await expectSame('<!ENTITY % m SYSTEM "missing.mod"><!ELEMENT a EMPTY>', "<!ELEMENT a EMPTY>");
  });

  it("resolves URLs and absolute paths", async () => {
    expect(await loadedFrom("http://a.example/one/two.dtd")).toEqual([
      "http://a.example/x.mod",
      "http://b.example/y.mod",
      "http://a.example/z.mod",
    ]);
    const others = ["http://b.example/y.mod", "/z.mod"];
    expect(await loadedFrom("/one/two.dtd")).toEqual(["/x.mod", ...others]);
    expect(await loadedFrom("one/two.dtd")).toEqual(["x.mod", ...others]);
    expect(await loadedFrom("two.dtd")).toEqual(["../x.mod", ...others]);
  });

  it("count as first declared", async () => {
    await expectSame(
      `<!ENTITY % x "b"><!ENTITY % x "c"><!ELEMENT a (%x;)>${B_AND_C}`,
      `<!ELEMENT a (b)>${B_AND_C}`,
    );
  });

  it("are not references in a default, or behind a percent sign on its own", async () => {
    await expectSame(
      '<!ELEMENT a EMPTY><!ATTLIST a w CDATA "100%;" v CDATA "%x;">',
      '<!ELEMENT a EMPTY><!ATTLIST a w CDATA "100&#37;;" v CDATA "&#37;x;">',
    );
  });

  it("can declare others, with a character reference for the percent sign", async () => {
    await expectSame(
      `<!ENTITY % d "<!ENTITY &#37; x 'b'>">%d;<!ELEMENT a (%x;)>${B_AND_C}`,
      `<!ELEMENT a (b)>${B_AND_C}`,
    );
  });

  it("cannot refer to themselves", async () => {
    for (const [dtd, name] of [
      ['<!ENTITY % c "&#37;c;">\n<!ELEMENT a (%c;)>', "c"],
      ['<!ENTITY % c "&#37;c;">\n%c;', "c"],
      ['<!ENTITY % c "&#37;d;"><!ENTITY % d "&#37;c;">\n%c;', "c"],
      ['<!ENTITY % f SYSTEM "main.dtd">\n%f;', "f"],
    ] as const) {
      const error = await errorOf(dtd);
      expect(error.message).toBe(
        `Parameter entity %${name}; refers to itself (main.dtd, line 2, column 1)`,
      );
    }
  });

  it("cannot grow without end, and are rejected fast", async () => {
    for (const start of ["xxxxxxxxxx", ""]) {
      const names = [..."bcdefghij"];
      const growing = names.map((name, index) => {
        const previous = "abcdefghi"[index] ?? "";
        return `<!ENTITY % ${name} "${`&#37;${previous};`.repeat(10)}">`;
      });
      const before = performance.now();
      const error = await errorOf(
        `<!ENTITY % a "${start}">${growing.join("")}\n<!ELEMENT z (%j;)>`,
      );
      expect(error.message).toContain("The parameter entities are too long");
      expect(performance.now() - before).toBeLessThan(20_000);
    }
  }, 60_000);
});

describe("conditional sections", () => {
  it("keeps INCLUDE and drops IGNORE, also nested", async () => {
    await expectSame(
      `<![INCLUDE[<!ELEMENT a (b)><![ INCLUDE [${B_AND_C}]]>]]>
<![IGNORE[<!ELEMENT a (c)><![INCLUDE[ x ]]> "]]>
<![IGNORE[]]>`,
      `<!ELEMENT a (b)>${B_AND_C}`,
    );
  });

  it("takes the keyword from a parameter entity", async () => {
    await expectSame(
      `<!ENTITY % yes "INCLUDE"><!ENTITY % yes "IGNORE"><!ENTITY % no 'IGNORE'>
<![%yes;[<!ELEMENT a (b)>]]><![ %no; [<!ELEMENT a (c)>]]>${B_AND_C}`,
      `<!ELEMENT a (b)>${B_AND_C}`,
    );
  });
});
