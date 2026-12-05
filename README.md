# Aztec Code generator [![LICENSE](img/license.svg)](LICENSE)

Generate Aztec Codes and Aztec Runes as SVG in pure JavaScript. The encoder supports Compact and Full-range symbols and has no runtime dependencies.

### [Aztec Code Generator](https://datalog.github.io/demo/aztec-svg/) (Live Demo)


<a href="https://datalog.github.io/demo/aztec-svg/" title="Open the Aztec Code playground">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="img/find-joy-in-creating-dark.svg">
		<img src="img/find-joy-in-creating.svg" alt="Open the Aztec Code playground" width="100%">
	</picture>
</a>


> [!NOTE]
> Use [aztec.min.js](aztec.min.js) in production. Read [aztec.js](aztec.js) to see how the generator works. Both files expose the same API.

## Quick start

### In an HTML page

Load the generator and append the SVG element to the page. Pass a string for the default settings.

```html
<div id="symbol"></div>
<script src="aztec.min.js"></script>
<script>
	document.getElementById('symbol')
		.appendChild(AztecCode('Hello, world!'));
</script>
```

### In Node.js

Set `str: true` to get SVG markup without a browser DOM.

```js
const AztecCode = require('./aztec.min.js');
const svg = AztecCode({ msg: 'Hello, world!', str: true });
```

## Options

Pass an options object to customize the symbol or its SVG. Start with `msg`. Use `typ` or `ver` to choose a symbol format and `ecc` to set the minimum error correction. Set `dim` for the SVG size in pixels and `pad` for the margin in modules.

| Option | Default | Values |
| --- | --- | --- |
| `msg` |  | String or array of bytes from 0 to 255. Rune takes an integer or a decimal string from 0 to 255. |
| `ver` | `0` | Use `0` for automatic sizing. Use `-1` through `-4` for Compact, `1` through `32` for Full range, or `'rune'` for an 11 × 11 Rune. |
| `typ` | `'auto'` | `'auto'`, `'compact'`, or `'full'` when `ver` is automatic. |
| `ecc` | `23` | Minimum error correction as a percentage from 5 to 95. The encoder rounds up the resulting codeword count and adds 3. All unused positions hold Reed-Solomon checkwords. |
| `eci` | Automatic | Explicit ECI assignment from 0 to 999999. See [Text encoding](#text-encoding). |
| `seg` |  | Array of message segments in place of the top-level `msg`. |
| ↳ `seg[].msg` |  | Segment payload as text or an array of bytes. |
| ↳ `seg[].eci` | Inherits active ECI | Optional ECI assignment. It applies from this segment until the next ECI change. |
| `esc` | `false` | When enabled, parses escapes and commands in text. |
| `gs1` | `false` | When enabled, inserts a leading FNC1 and encodes `<GS>` and U+001D separators as FNC1. |
| `ini` | `false` | When enabled, sets the reader initialization flag. Available in Compact 1 and Full range with 1 to 22 layers. |
| `sap` |  | Structured Append header for one part of a message. |
| ↳ `sap.idx` |  | Position of this part, from 1 through `sap.cnt`. |
| ↳ `sap.cnt` |  | Total number of parts, from 2 through 26. Use the same value for every part. |
| ↳ `sap.fid` |  | Optional file ID shared by all parts. Use Latin-1 text without spaces. |
| `dim` | `256` | SVG height and width in pixels. |
| `pad` | `2` | Margin in modules. Use 0 for no margin. |
| `pal` | `['#000']` | Array of SVG colors in hex notation. |
| ↳ `pal[0]` | `#000` | Foreground color. |
| ↳ `pal[1]` | Transparent | Optional background color. For reversed reflectance, use a light foreground and a dark background. |
| `mir` | `false` | When enabled, mirrors the foreground horizontally. |
| `str` | `false` | When enabled, returns SVG markup as a string. |
| `vrb` | `false` | When enabled, draws each dark module as a square subpath. |


## Text encoding

For ordinary text, pass a JavaScript string and leave `eci` unset. The encoder uses ISO-8859-1 when all characters fit. For text with characters such as Cyrillic letters or emoji, it uses UTF-8 and sets ECI 26. ECI tells the reader which character encoding to use when interpreting the bytes.

Set `eci` explicitly if the receiving system expects a particular encoding. The generator can convert strings directly to ISO-8859-1, UTF-8, UTF-16BE/LE, and UTF-32BE/LE. For other encodings, such as Shift_JIS, supply pre-encoded bytes in `msg`, in a segment, or with byte escapes.

Use `seg` when a single symbol needs multiple encodings. A segment's ECI stays active until another segment or an inline command changes it. See [Escapes and commands](#escapes-and-commands) for an example that combines text and Shift_JIS bytes.

## Escapes and commands

With `esc: true`, `\xNN` inserts one raw byte, `\\` inserts a backslash, and `<FNC1>` inserts FNC1 in any position. `<GS>` inserts the group separator, as FNC1 when GS1 is active. A leading `<FNC1>` also enables GS1 handling. Place FNC1 after one letter or two digits for the AIM application-indicator form.

With escapes enabled, `<ECI:nnnnnn>` changes the ECI assignment within a message.

```js
AztecCode({ msg: '010950600013435210LOT7<GS>17270101', gs1: true, esc: true });
AztecCode({ msg: 'Part two', sap: { idx: 2, cnt: 3, fid: 'TICKET' } });
AztecCode({ seg: [
	 { msg: 'café', eci: 3 }
	,{ msg: [0x93, 0xfa], eci: 20 } // 日 in Shift_JIS
	,{ msg: ' 🚄', eci: 26 }
] });
```

## Symbol formats

Leave `ver` unset for automatic sizing. Use `typ: 'compact'` or `typ: 'full'` to limit the search to one family while still letting the encoder pick the layer count. Set `ver` when you need a fixed symbol size. For a single integer from 0 to 255, choose the fixed-size Rune with `ver: 'rune'`.

| Format | Layers | Symbol size (modules) | Example |
| --- | --- | --- | --- |
| Compact | 1 to 4 | 15 × 15 to 27 × 27 | `AztecCode({ msg: 'Hello', typ: 'compact' })` |
| Full range | 1 to 32 | 19 × 19 to 151 × 151 | `AztecCode({ msg: 'Hello', typ: 'full' })` |
| Rune | Fixed | 11 × 11 | `AztecCode({ msg: 23, ver: 'rune' })` |

## SVG output

By default, the generator draws the dark modules as a single SVG path. It traces the outlines and any holes, skipping edges shared by neighboring modules. It combines each straight run into one line segment. This keeps the SVG compact and preserves the exact shape of the code.

Read more about how tracing outlines reduces SVG size in [SVG contours in Data Matrix](https://github.com/datalog/datamatrix-svg#svg-contours).

## Credits and license

The symbology follows [ISO/IEC 24778:2024](https://www.iso.org/standard/82441.html).

Copyright © 2026 Constantine. Released under the [MIT License](LICENSE).
