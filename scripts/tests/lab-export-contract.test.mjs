import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { allResolvedToDist, compileSnippetsAgainstDist, jsxParseErrors } from "../../packages/sklo/tests/helpers/compile-snippets.mjs";

// The lab's Export dialog writes code and an agent prompt that people paste into their own projects. These checks
// fail when either names a component, prop or optics key the library no longer has, quotes a stale limit, drops
// tuned optics on round-trip, emits invalid TSX/JSX, or puts the controls beneath GlassScrollEdge.

// labExport imports its sibling site modules extensionless, which the loader resolves as Next does.
register(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib/web-src-loader.mjs")));
const {
  DEFAULT_TUNING,
  ELASTICITY_DEFAULTS,
  PACKAGE_NAME,
  SKILL_SOURCE,
  VARIANT_DEFAULTS,
  generateLabCode,
  generateLabPrompt,
} = await import(
  "../../apps/web/src/lib/labExport.ts"
);
import { formatCssColor, GLASS_MOTION_PRESETS, GLASS_VARIANTS, resolveGlassConfig } from "../../packages/sklo/src/core/index.ts";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const pkg = JSON.parse(read("../../packages/sklo/package.json"));
const presets = read("../../packages/sklo/src/core/presets.ts");
const readme = read("../../README.md");

function sourceFiles(dir) {
  return readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(`${dir}${entry.name}/`)
      : /\.tsx?$/.test(entry.name)
        ? [read(`${dir}${entry.name}`)]
        : [],
  );
}
const exported = new Set(
  [...sourceFiles("../../packages/sklo/src/").join("\n").matchAll(/^export (?:function|const|class|interface|type) (\w+)/gm)].map(
    (m) => m[1],
  ),
);

function interfaceKeys(name) {
  const m = presets.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `${name} not found in presets.ts`);
  return [...m[1].matchAll(/^\s+readonly (\w+)\??:/gm)].map((x) => x[1]);
}

const defaults = DEFAULT_TUNING;
// Everything the lab can tune moved off its default, so every line is written.
const tuned = {
  variant: "clear",
  tintColor: "oklch(0.4 0.1 250)",
  bodyOpacity: 0.3,
  frost: 9,
  refraction: 0.8,
  dispersion: 0.3,
  bezel: 18,
  motionPreset: "bouncy",
  elasticity: 0.7,
};

const outputs = [];
for (const config of [defaults, tuned]) {
  for (const scope of ["material", "scene"]) {
    for (const language of ["tsx", "jsx"]) {
      outputs.push({ label: `${scope} ${language}`, scope, text: generateLabCode(config, language, scope) });
    }
    outputs.push({ label: `${scope} prompt`, scope, text: generateLabPrompt(config, scope) });
  }
}

/** Keys of the `glass` object and of its `optics` block, as written in an output. */
function glassKeys(text) {
  const block = text.match(/const glass(?:: GlassMaterialProps)? = \{\n([\s\S]*?)\n\};/)?.[1];
  assert.ok(block, "no `const glass = { ... };` block");
  const optics = block.match(/ {2}optics: \{\n([\s\S]*?)\n {2}\},/)?.[1] ?? "";
  const top = block.replace(/ {2}optics: \{[\s\S]*?\n {2}\},/, "  optics: {},");
  return {
    material: [...top.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]),
    optics: [...optics.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]),
  };
}

test("every Glass* name the export writes is exported by the library", () => {
  for (const { label, text } of outputs) {
    const named = new Set([...text.matchAll(/\b(Glass[A-Z]\w*)\b/g)].map((m) => m[1]));
    const missing = [...named].filter((name) => !exported.has(name));
    assert.deepEqual(missing, [], `${label} names things the library does not export: ${missing.join(", ")}`);
  }
});

test("the glass object uses only real material props and optics keys", () => {
  const materialProps = interfaceKeys("GlassMaterialProps");
  const opticsKeys = interfaceKeys("GlassOpticsOverride");
  for (const { label, text } of outputs) {
    const { material, optics } = glassKeys(text);
    const badMaterial = material.filter((key) => !materialProps.includes(key));
    const badOptics = optics.filter((key) => !opticsKeys.includes(key));
    assert.deepEqual(badMaterial, [], `${label} writes unknown material props: ${badMaterial.join(", ")}`);
    assert.deepEqual(badOptics, [], `${label} writes unknown optics keys: ${badOptics.join(", ")}`);
  }
});

test("the export's own defaults table is the library's", () => {
  for (const [variant, seed] of Object.entries(GLASS_VARIANTS)) {
    assert.deepEqual(VARIANT_DEFAULTS[variant], {
      tintColor: formatCssColor(seed.tintColor, "hex"),
      bodyOpacity: seed.tintAlpha,
      frost: seed.blur,
      refraction: seed.strength,
      dispersion: seed.loupeDispersion,
      bezel: seed.bezel,
    });
  }
  for (const [preset, seed] of Object.entries(GLASS_MOTION_PRESETS)) {
    assert.equal(ELASTICITY_DEFAULTS[preset], seed.elasticity, preset);
  }
});

test("tuned values reach the code and the prompt; defaults stay out", () => {
  for (const scope of ["material", "scene"]) {
    for (const text of [generateLabCode(tuned, "tsx", scope), generateLabPrompt(tuned, scope)]) {
      for (const line of [
        `variant: "clear",`,
        `refraction: 0.80,`,
        `dispersion: 0.30,`,
        `frost: 9.0,`,
        `preset: "bouncy",`,
        `elasticity: 0.70,`,
        `bezel: 18,`,
        `tintColor: "oklch(0.4 0.1 250)",`,
        `bodyOpacity: 0.30,`,
      ]) {
        assert.ok(text.includes(line), `${scope}: ${line}`);
      }
    }
    assert.match(generateLabCode(defaults, "tsx", scope), /const glass: GlassMaterialProps = \{\n {2}variant: "regular",\n\};/);
  }
});

test("every glass control in the scene gets the material", () => {
  for (const { label, scope, text } of outputs) {
    if (scope !== "scene") continue;
    const controls = [...text.matchAll(/<(Glass\w+)[ >]/g)].map((m) => m[0] + text.slice(m.index + m[0].length, m.index + m[0].length + 10));
    assert.ok(controls.length >= 2, label);
    for (const control of controls) assert.match(control, /^<Glass\w+ \{\.\.\.glass\}/, `${label}: ${control}`);
  }
});

test("the prompt says how glass finds what is behind it, and how to center a control", () => {
  for (const scope of ["material", "scene"]) {
    const prompt = generateLabPrompt(tuned, scope);
    assert.match(prompt, /`data-sklo-ignore`/);
    assert.ok(prompt.includes("`translate: -50% 0`"), "not with transform");
  }
});

test("odd tint strings and float noise still give valid code", () => {
  const odd = {
    ...tuned,
    tintColor: 'color(display-p3 1 0 0) /* "x" \\ */',
    bezel: 17.000000000000004,
  };
  const code = generateLabCode(odd, "tsx", "scene");
  assert.ok(code.includes(`tintColor: ${JSON.stringify(odd.tintColor)},`), "tint must be an escaped string literal");
  assert.match(code, /bezel: 17,/);
});

test("the prompt quotes the real package and skill source", () => {
  assert.equal(PACKAGE_NAME, pkg.name);
  assert.ok(readme.includes(`npx skills add ${SKILL_SOURCE}`), "the README installs the skill from another source");
});

/** The lab right after choosing a variant. */
const presetLabConfig = (variant) => ({ ...defaults, variant, ...VARIANT_DEFAULTS[variant] });

/** Parses `const glass = { ... };` via the TypeScript AST into a plain JS object without eval. */
function parseGlassLiteral(text, label) {
  const m = text.match(/const glass(?:: GlassMaterialProps)? = (\{[\s\S]*?\n\});/);
  assert.ok(m, `${label}: missing const glass declaration`);
  const sf = ts.createSourceFile("glass.ts", `const g = ${m[1]};`, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  assert.equal(sf.parseDiagnostics?.length ?? 0, 0, `${label}: glass literal failed to parse`);
  const decl = sf.statements[0].declarationList.declarations[0];
  const evalNode = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const obj = {};
      for (const prop of node.properties) {
        assert.ok(ts.isPropertyAssignment(prop), `${label}: unexpected property kind`);
        const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
        assert.ok(key, `${label}: unexpected property name`);
        obj[key] = evalNode(prop.initializer);
      }
      return obj;
    }
    if (ts.isStringLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
      return -evalNode(node.operand);
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    assert.fail(`${label}: unsupported literal node kind ${ts.SyntaxKind[node.kind]}`);
  };
  return evalNode(decl.initializer);
}

/** Resolves a lab config the way MaterialLab gives it to its controls. */
function resolveAsLab(c) {
  return resolveGlassConfig({
    variant: c.variant,
    refraction: c.refraction,
    dispersion: c.dispersion,
    frost: c.frost,
    motion: { preset: c.motionPreset, elasticity: c.elasticity },
    optics: {
      bezel: Math.round(c.bezel),
      ...(c.tintColor.trim() ? { tintColor: c.tintColor.trim() } : {}),
      bodyOpacity: c.bodyOpacity,
    },
  });
}

test("untouched regular, clear and tinted presets emit no redundant optics block", () => {
  for (const variant of ["regular", "clear", "tinted"]) {
    const cfg = presetLabConfig(variant);
    for (const scope of ["material", "scene"]) {
      assert.doesNotMatch(
        generateLabCode(cfg, "tsx", scope),
        /optics:/,
        `untouched ${variant} (${scope} tsx) should not emit redundant optics`,
      );
      assert.doesNotMatch(
        generateLabPrompt(cfg, scope),
        /optics:/,
        `untouched ${variant} (${scope} prompt) should not emit redundant optics`,
      );
    }
  }
});

test("exported glass round-trips through resolveGlassConfig across every variant and 1-step edit", () => {
  const cases = [
    ["untouched regular", presetLabConfig("regular")],
    ["untouched clear", presetLabConfig("clear")],
    ["untouched tinted", presetLabConfig("tinted")],
    ["everything tuned", tuned],
    ["tinted tuned to regular's defaults", { ...presetLabConfig("tinted"), ...VARIANT_DEFAULTS.regular }],
    ["clear tuned to regular's defaults", { ...presetLabConfig("clear"), ...VARIANT_DEFAULTS.regular }],
    [
      "1-step slider nudges on regular (IEEE-754 edge)",
      { ...presetLabConfig("regular"), bodyOpacity: 0.01, refraction: 0.98, dispersion: 0.6, frost: 24.5, elasticity: 0.95 },
    ],
    ["smooth, rigid", { ...presetLabConfig("regular"), motionPreset: "smooth", elasticity: 0 }],
    [
      "wide-gamut oklch tint with alpha",
      { ...presetLabConfig("tinted"), tintColor: "oklch(0.45 0.14 250 / 0.75)", bodyOpacity: 0.4 },
    ],
    [
      "whitespace tint and near-zero negatives",
      { ...presetLabConfig("regular"), tintColor: "   ", frost: -0.01, refraction: -0.001 },
    ],
  ];

  for (const [name, cfg] of cases) {
    const code = generateLabCode(cfg, "tsx", "material");
    assert.doesNotMatch(code, /:\s*-0(?:\.0+)?\b/, `${name}: must not emit negative zero`);
    assert.doesNotMatch(code, /tintColor:\s*""/, `${name}: must not emit empty tintColor`);

    const expected = resolveAsLab(cfg);
    for (const [label, text] of [
      [`${name} (tsx)`, code],
      [`${name} (prompt)`, generateLabPrompt(cfg, "material")],
    ]) {
      const parsed = parseGlassLiteral(text, label);
      const actual = resolveGlassConfig(parsed);
      for (const key of Object.keys(expected)) {
        if (typeof expected[key] === "number") {
          const step = key === "blur" ? 0.06 : 0.006;
          assert.ok(Math.abs(actual[key] - expected[key]) < step, `${label}: ${key} ${actual[key]} vs ${expected[key]}`);
        } else {
          assert.deepEqual(actual[key], expected[key], `${label}: ${key}`);
        }
      }
    }
  }
});

test("the controls of the scene are pinned above GlassScrollEdge", () => {
  const css = read("../../packages/sklo/src/styles/styles.css");
  const start = css.indexOf(".sklo-scroll-edge {");
  assert.ok(start >= 0, ".sklo-scroll-edge rule not found in styles.css");
  const scrollEdgeRule = css.slice(start, css.indexOf("}", start));
  const scrollEdgeZ = Number(scrollEdgeRule.match(/z-index:\s*(\d+)/)?.[1]);
  assert.ok(Number.isFinite(scrollEdgeZ), "could not parse .sklo-scroll-edge z-index");

  for (const language of ["tsx", "jsx"]) {
    const code = generateLabCode(tuned, language, "scene");
    const dock = Number(code.match(/position:\s*"fixed"[\s\S]{0,80}zIndex:\s*(\d+)/)?.[1]);
    assert.ok(dock > scrollEdgeZ, `${language}: zIndex ${dock} must exceed ${scrollEdgeZ}`);
  }
  assert.ok(generateLabPrompt(tuned, "scene").includes(`\`GlassScrollEdge\` (${scrollEdgeZ})`));
});

test("generated TSX compiles cleanly under strict TypeScript and JSX leaks zero TS syntax", () => {
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../packages/sklo");
  const virtualDir = path.join(pkgRoot, "__virtual_export_check__");
  const ambientPath = path.join(virtualDir, "css.d.ts");
  const virtualFiles = new Map([
    [ambientPath, `declare module "${PACKAGE_NAME}/styles.css";\n`],
  ]);

  const tsxEntries = [];
  for (const [cfgName, cfg] of [
    ["defaults", defaults],
    ["tuned", tuned],
    ["tinted", presetLabConfig("tinted")],
  ]) {
    for (const scope of ["material", "scene"]) {
      const file = path.join(virtualDir, `${cfgName}-${scope}.tsx`);
      virtualFiles.set(file, generateLabCode(cfg, "tsx", scope));
      tsxEntries.push(file);

      // Verify JSX parses cleanly with zero TypeScript-only syntax nodes.
      const jsxCode = generateLabCode(cfg, "jsx", scope);
      const sf = ts.createSourceFile(`${cfgName}-${scope}.jsx`, jsxCode, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JSX);
      assert.equal(
        sf.parseDiagnostics?.length ?? 0,
        0,
        `${cfgName}-${scope}.jsx parse errors: ${sf.parseDiagnostics?.map((d) => d.messageText).join("; ")}`,
      );
      const visit = (node) => {
        assert.ok(!ts.isInterfaceDeclaration(node), `${cfgName}-${scope}.jsx contains TS interface`);
        assert.ok(!ts.isTypeAliasDeclaration(node), `${cfgName}-${scope}.jsx contains TS type alias`);
        assert.ok(!ts.isTypeNode(node), `${cfgName}-${scope}.jsx contains TS type annotation`);
        if (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) {
          assert.fail(`${cfgName}-${scope}.jsx contains import type`);
        }
        if (ts.isCallExpression(node) && node.typeArguments?.length) {
          assert.fail(`${cfgName}-${scope}.jsx contains generic type arguments`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
  }

  const options = {
    target: ts.ScriptTarget.ES2022,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noUnusedLocals: true,
    noUnusedParameters: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    baseUrl: pkgRoot,
    paths: {
      [PACKAGE_NAME]: ["./src/index.ts"],
    },
  };

  const defaultHost = ts.createCompilerHost(options);
  const host = {
    ...defaultHost,
    fileExists: (f) => virtualFiles.has(path.resolve(f)) || defaultHost.fileExists(f),
    readFile: (f) => virtualFiles.get(path.resolve(f)) ?? defaultHost.readFile(f),
    getSourceFile: (f, langVersion, onError, shouldCreate) => {
      const content = virtualFiles.get(path.resolve(f));
      if (content !== undefined) return ts.createSourceFile(f, content, langVersion);
      return defaultHost.getSourceFile(f, langVersion, onError, shouldCreate);
    },
  };
  assert.ok(existsSync(path.join(pkgRoot, "src/index.ts")));

  const program = ts.createProgram([ambientPath, ...tsxEntries], options, host);
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && virtualFiles.has(path.resolve(d.file.fileName)));
  assert.deepEqual(
    diagnostics.map((d) => `${path.basename(d.file.fileName)}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`),
    [],
    "generated TSX must compile with zero TypeScript errors",
  );
});

test("prompt uses precise design-engineering language without vague vibe words", () => {
  for (const cfg of [defaults, tuned, presetLabConfig("tinted")]) {
    for (const scope of ["material", "scene"]) {
      const prompt = generateLabPrompt(cfg, scope);
      assert.doesNotMatch(
        prompt,
        /\b(clean|modern|sleek|make it pop|feels nice|intuitive)\b/i,
        `${scope} prompt should name observable properties instead of vague vibe words`,
      );
      assert.match(prompt, /:focus-visible/, `${scope} prompt should require visible keyboard focus`);
      assert.match(prompt, /prefers-reduced-motion/, `${scope} prompt should verify reduced motion`);
      assert.match(prompt, /transform.*opacity|opacity.*transform/i, `${scope} prompt should keep surrounding motion GPU-composited`);
    }
  }
});

test("every prompt keeps adaptive contrast on", () => {
  for (const scope of ["material", "scene"]) {
    assert.match(generateLabPrompt(tuned, scope), /keep `adaptiveContrast` on/i, scope);
  }
});

test("the prompt names deliberate off-default material choices", () => {
  const custom = {
    ...defaults,
    refraction: 0,
    frost: 0,
    dispersion: 0,
  };
  const prompt = generateLabPrompt(custom, "material");
  assert.match(prompt, /refraction is set to 0/i);
  assert.match(prompt, /frost is set to 0/i);
  assert.match(prompt, /dispersion is set to 0/i);

  // High frost should also be articulated so agents don't dial it back.
  const frosted = { ...defaults, frost: 32 };
  assert.match(generateLabPrompt(frosted, "material"), /32\.0 px/);
});

test("the export is the material alone unless the scene is asked for", () => {
  const code = generateLabCode(defaults);
  assert.match(code, /^export const glass: GlassMaterialProps = \{$/m);
  assert.doesNotMatch(code, /^import (?!type)|^(?! \*).*<Glass/m, "no component, and nothing to run");
  const prompt = generateLabPrompt(defaults);
  assert.ok(prompt.includes("Add Liquid Glass to this project's floating controls"), "it is for the user's own controls");
  assert.ok(!prompt.includes("<GlassTabBar"), "no demo controls");
});

test("the motion feel is written only when it is not the default, and the prompt names it", () => {
  // The default feel should not emit a redundant motion block
  assert.doesNotMatch(generateLabCode(defaults, "tsx", "material"), /\bmotion:/);

  // An untouched smooth preset writes only preset: "smooth"
  const smooth = { ...defaults, motionPreset: "smooth", elasticity: ELASTICITY_DEFAULTS.smooth };
  assert.match(generateLabCode(smooth, "tsx", "material"), /motion:\s*\{\s*preset:\s*"smooth",\s*\}/);
  assert.match(generateLabPrompt(smooth, "material"), /smooth/i);

  const prompt = generateLabPrompt({ ...defaults, motionPreset: "bouncy", elasticity: 0 }, "material");
  assert.match(prompt, /bouncy/i);
  assert.match(prompt, /elasticity is set to 0/i);
});

// Icons come from the user's own library. The scene export shows the lab's four tabs and its round button
// as the lab has them, from Phosphor.
test("the scene export shows the lab's icons from Phosphor", () => {
  const code = generateLabCode(defaults, "tsx", "scene");
  assert.match(code, /^import \{ CopyIcon, HeartIcon, HouseIcon, MagnifyingGlassIcon, StackIcon \} from "@phosphor-icons\/react";$/m);
  const fills = (icon) => `(active) => <${icon} weight={active ? "fill" : "bold"} />`;
  for (const [id, label, icon] of [["home", "Home", fills("HouseIcon")], ["search", "Search", `<MagnifyingGlassIcon weight="bold" />`], ["saved", "Saved", fills("HeartIcon")], ["library", "Library", fills("StackIcon")]]) {
    assert.ok(code.includes(`{ id: "${id}", label: "${label}", icon: ${icon} },`), `${id} tab`);
  }
  assert.match(code, /npm install @phosphor-icons\/react/);
  assert.match(code, /<GlassButton \{\.\.\.glass\} iconOnly [^>]*leadingIcon=\{<CopyIcon weight="bold" \/>\} aria-label="Copy" \/>/);
  assert.doesNotMatch(code, /--sklo-icon-size/, "every slot has the size the lab shows");
  assert.doesNotMatch(code, /<svg|function \w+Icon|\/icons"/, "no hand-drawn or inline icons");
  assert.doesNotMatch(generateLabCode(defaults, "tsx", "material"), /phosphor/, "the material export has no icons");
  const prompt = generateLabPrompt(defaults, "scene");
  assert.match(prompt, /@phosphor-icons\/react[\s\S]*--sklo-icon-size/, "the prompt says how icons are passed");
  assert.doesNotMatch(prompt, /SearchIcon/, "the prompt names no icon it never defines");
});

test("scene and material exports type-check against the built dist/ and Phosphor (100%)", () => {
  const snippets = [];
  for (const [label, cfg] of [["regular", defaults], ["tuned", tuned], ["clear", presetLabConfig("clear")]]) {
    for (const mode of ["scene", "material"]) {
      snippets.push([`lab-${label}-${mode}`, generateLabCode(cfg, "tsx", mode)]);
      assert.deepEqual(jsxParseErrors(`lab-${label}-${mode}`, generateLabCode(cfg, "jsx", mode)), [], `${label}-${mode}.jsx`);
    }
  }
  const { errors, resolved } = compileSnippetsAgainstDist(snippets);
  const failed = Object.entries(errors).filter(([, e]) => e.length);
  assert.deepEqual(failed, [], `${snippets.length - failed.length}/${snippets.length} compile`);
  assert.ok(allResolvedToDist(resolved), JSON.stringify(resolved));
});
