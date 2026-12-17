// Original SHOP demo illustrations. No third-party artwork is used.
const sharp = require("sharp");
const { join } = require("node:path");
const studies = require("./demo-illustrations.cjs");

const drawings = {
  "travel-tumbler": `<g transform="rotate(-9 400 400)">
    <path d="M277 246 Q400 220 523 246 L489 608 Q400 650 311 608Z" fill="url(#metal)" stroke="#576b67" stroke-width="3"/>
    <ellipse cx="400" cy="247" rx="123" ry="31" fill="#43524f"/>
    <path d="M274 231 Q400 195 526 231 L526 253 Q400 283 274 253Z" fill="url(#dark)"/>
    <ellipse cx="400" cy="229" rx="126" ry="29" fill="#63736e" stroke="#36443f" stroke-width="3"/>
    <ellipse cx="400" cy="226" rx="105" ry="18" fill="#82918a"/>
    <rect x="443" y="215" width="38" height="12" rx="6" fill="#34443e"/>
    <path d="M320 296 L344 570" stroke="#c0d3c9" stroke-opacity=".5" stroke-width="7" stroke-linecap="round"/>
    <path d="M314 595 Q400 628 488 595" fill="none" stroke="#52655c" stroke-width="3"/>
  </g>`,
  "lavender-eye-pillow": `<g transform="rotate(-13 400 400)">
    <path d="M152 344 Q169 277 252 281 Q323 284 400 309 Q484 281 553 282 Q626 285 648 347
      Q666 425 605 486 Q552 527 477 507 L400 480 Q320 520 245 507 Q174 492 151 431 Q139 386 152 344Z"
      fill="url(#lavender)" stroke="#716385" stroke-width="4"/>
    <path d="M166 348 Q191 293 257 300 Q334 304 400 328 Q488 298 553 302 Q613 306 632 354
      Q647 421 592 472 Q546 507 482 487 L399 461 Q315 500 252 487 Q186 474 169 426 Q157 389 166 348Z"
      fill="none" stroke="#dbcee5" stroke-width="3" stroke-dasharray="5 5"/>
    <path d="M178 352 Q234 314 318 337 M439 336 Q543 300 602 349" fill="none" stroke="#e5d9ec" stroke-opacity=".55" stroke-width="6"/>
    <path d="M638 377 Q704 382 685 424 Q668 446 636 438" fill="none" stroke="#87749a" stroke-width="16"/>
  </g>`,
  "pocket-repair-kit": `<g transform="rotate(-10 400 400)">
    <rect x="157" y="239" width="487" height="330" rx="47" fill="url(#case)" stroke="#665640" stroke-width="4"/>
    <rect x="174" y="255" width="452" height="296" rx="37" fill="none" stroke="#d4b78b" stroke-width="3" stroke-dasharray="5 5"/>
    <path d="M190 404 H610" stroke="#685743" stroke-width="5"/>
    <path d="M210 410 H590" stroke="#d7be92" stroke-width="2" stroke-dasharray="4 4"/>
    <g transform="translate(244 310) rotate(-5)">
      <rect width="83" height="49" rx="9" fill="#d4a19a"/><path d="M8 10 H75 M8 20 H75 M8 30 H75 M8 40 H75" stroke="#a66d68" stroke-width="3"/>
    </g>
    <g transform="translate(353 313)"><rect width="83" height="49" rx="9" fill="#eee0c3"/><path d="M8 10 H75 M8 20 H75 M8 30 H75 M8 40 H75" stroke="#b3a186" stroke-width="3"/></g>
    <g fill="#705e48" stroke="#e2c69e" stroke-width="3"><circle cx="290" cy="480" r="26"/><circle cx="363" cy="480" r="22"/></g>
    <path d="M442 492 L562 447" stroke="#e4ded1" stroke-width="5" stroke-linecap="round"/>
    <path d="M453 487 L557 450" stroke="#827d72" stroke-width="1"/>
  </g>`,
};
Object.assign(drawings, studies);
const defs = `<defs>
  <radialGradient id="bg" cx="35%" cy="24%" r="85%"><stop stop-color="#f7f0e5"/><stop offset="1" stop-color="#d2c3af"/></radialGradient>
  <linearGradient id="metal"><stop stop-color="#607c72"/><stop offset=".22" stop-color="#a4bbb0"/><stop offset=".53" stop-color="#819b90"/><stop offset=".88" stop-color="#526c60"/><stop offset="1" stop-color="#718a7e"/></linearGradient>
  <linearGradient id="dark" x2="0" y2="1"><stop stop-color="#66766e"/><stop offset="1" stop-color="#34463e"/></linearGradient>
  <linearGradient id="lavender" x2=".9" y2="1"><stop stop-color="#c6b6d1"/><stop offset=".5" stop-color="#a893b9"/><stop offset="1" stop-color="#827097"/></linearGradient>
  <linearGradient id="case" x2=".8" y2="1"><stop stop-color="#c6a77d"/><stop offset=".5" stop-color="#ae8e65"/><stop offset="1" stop-color="#896d4c"/></linearGradient>
  <linearGradient id="fabric" x2=".85" y2="1"><stop stop-color="#c4b396"/><stop offset=".48" stop-color="#aa9779"/><stop offset="1" stop-color="#827257"/></linearGradient>
  <linearGradient id="ceramic" x2=".9" y2="1"><stop stop-color="#f5e9d4"/><stop offset=".5" stop-color="#d9c8ac"/><stop offset="1" stop-color="#ae9b80"/></linearGradient>
  <pattern id="mesh" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#85755e"/><path d="M0 0 L12 12 M12 0 L0 12" stroke="#b2a086" stroke-width="2"/></pattern>
  <filter id="shadow" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="24"/></filter>
</defs>`;

async function main() {
  const categories = require("./demo-catalog.cjs");
  const catalog = categories.flatMap(category => category[3]);
  for (const [, , , image] of catalog) {
    if (!drawings[image]) throw new Error("Missing original illustration: " + image);
  }
  for (const [name, drawing] of Object.entries(drawings)) {
    const category = categories.find(entry => entry[3].some(item => item[3] === name))?.[1];
    const palette = ({ apparel: ["#a7aa91", "#818c73", "#58634d"], electronics: ["#a1aaa6", "#778681", "#4b5a54"],
      workspace: ["#a9b2b1", "#81918f", "#536763"], fitness: ["#a6b49c", "#80977c", "#546c54"] })[category];
    const themed = palette ? defs.replace(/<linearGradient id="fabric"[\s\S]*?<\/linearGradient>/,
      `<linearGradient id="fabric" x2=".85" y2="1"><stop stop-color="${palette[0]}"/><stop offset=".48" stop-color="${palette[1]}"/><stop offset="1" stop-color="${palette[2]}"/></linearGradient>`) : defs;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">${themed}
      <rect width="800" height="800" fill="url(#bg)"/>
      <ellipse cx="413" cy="${studies[name] ? 567 : 627}" rx="205" ry="32" fill="#685747" opacity=".24" filter="url(#shadow)"/>
      ${drawing}</svg>`;
    await sharp(Buffer.from(svg), { density: 144 }).webp({ quality: 86 }).toFile(join(__dirname, "..", "public", "demo", name + ".webp"));
  }
  const hero = `<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="867" viewBox="0 0 1300 867">
    ${defs}<defs>
      <linearGradient id="wall" x2=".8" y2="1"><stop stop-color="#f5e8d5"/><stop offset="1" stop-color="#bdab91"/></linearGradient>
      <linearGradient id="table" x2=".5" y2="1"><stop stop-color="#dfcbb0"/><stop offset="1" stop-color="#ab957a"/></linearGradient>
    </defs>
    <path fill="url(#wall)" d="M0 0 H1300 V867 H0Z"/>
    <path fill="#fff4dc" opacity=".28" d="M0 0 H360 L880 580 H570Z M425 0 H490 L1010 580 H944Z"/>
    <path fill="url(#table)" d="M0 563 Q650 535 1300 570 V867 H0Z"/>
    <path fill="#927a61" opacity=".22" d="M0 751 Q600 730 1300 758 V867 H0Z"/>
    <g opacity=".28" fill="#655440" filter="url(#shadow)">
      <ellipse cx="390" cy="652" rx="240" ry="34"/><ellipse cx="818" cy="635" rx="185" ry="31"/>
      <ellipse cx="1080" cy="723" rx="128" ry="24"/>
    </g>
    <g transform="translate(-32 -20) scale(1.05)">${drawings.kettle}</g>
    <g transform="translate(505 -45) scale(1.14)">${drawings.vase}</g>
    <g transform="translate(850 280) scale(.73)">${studies["stacking-stoneware-mugs"]}</g>
  </svg>`;
  const placeholder = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">
    <rect width="320" height="320" fill="#e8e2d9"/><rect x="100" y="112" width="120" height="96" rx="12" fill="none" stroke="#847a6b" stroke-width="5"/>
    <circle cx="134" cy="140" r="10" fill="#847a6b"/><path d="M105 192 L143 158 166 179 189 153 215 190" fill="none" stroke="#847a6b" stroke-width="5" stroke-linejoin="round"/>
  </svg>`;
  for (const [name, svg] of [["hero", hero], ["image-unavailable", placeholder]]) {
    await sharp(Buffer.from(svg)).webp({ quality: 86 }).toFile(join(__dirname, "..", "public", "demo", name + ".webp"));
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
