// Original vector product studies for the synthetic catalog.
const rect = (x, y, w, h, r, fill = "url(#case)") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="#675d50" stroke-width="3"/>`;
const path = (d, fill = "url(#case)", stroke = "#675d50", width = 3) => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;
const line = d => path(d, "none", "#776b5b", 3);
const ellipse = (x, y, rx, ry, fill) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="#675d50" stroke-width="3"/>`;
const group = (content, transform) => `<g transform="${transform}">${content}</g>`;
const shirt = (collar, seams = "") => path("M300 220 L225 246 148 365 225 409 270 346 264 585 Q400 610 536 585 L530 346 575 409 652 365 575 246 500 220 Q400 246 300 220Z", "url(#fabric)") + collar + seams;
const jacketSeams = line("M400 250 V594 M300 224 L340 308 400 265 460 308 500 224 M288 400 H350 V464 H288Z M450 400 H512 V464 H450Z M280 570 H520");
const longShirt = () => path("M300 220 L226 244 144 497 220 523 273 354 264 585 Q400 610 536 585 L527 354 580 523 656 497 574 244 500 220 Q400 246 300 220Z", "url(#fabric)") +
  line("M148 485 L225 509 M575 509 L652 485 M280 570 H520");
const pants = short => path(short ? "M286 224 H514 L555 490 420 505 400 365 380 505 245 490Z" : "M286 205 H514 L530 600 410 615 400 350 390 615 270 600Z", "url(#fabric)") +
  line("M288 250 H512 M400 250 V337 M305 254 Q308 308 340 316 M495 254 Q492 308 460 316");
const speaker = tall => tall
  ? rect(260, 210, 280, 390, 38, "url(#dark)") + rect(281, 260, 238, 302, 25, "url(#mesh)") + line("M318 235 H350 M380 235 H410 M445 235 H475")
  : rect(190, 308, 420, 225, 62, "url(#dark)") + rect(210, 330, 380, 177, 46, "url(#mesh)") + path("M560 308 Q640 210 645 286 Q645 330 600 352", "none", "#675d50", 14);
const pouch = (x = 190, y = 286, w = 420, h = 230) => rect(x, y, w, h, 48, "url(#fabric)") + line(`M${x + 20} ${y + 36} H${x + w - 20}`) + rect(x + w - 62, y + 29, 27, 12, 5, "url(#metal)");
const cup = (x, y, scale = 1) => group(path("M-70 -80 H65 L51 70 Q0 92 -52 70Z", "url(#ceramic)") +
  path("M63 -55 C145 -72 142 36 54 38", "none", "#807666", 18) + ellipse(-2, -80, 68, 18, "#b2a795"), `translate(${x} ${y}) scale(${scale})`);
const lamp = desk => path(desk ? "M260 551 L395 360 490 253" : "M400 548 V345", "none", "#776b58", 20) +
  ellipse(400, 565, 130, 30, "url(#metal)") + (desk
    ? path("M457 238 L540 197 602 272 509 313Z", "url(#metal)") + ellipse(400, 360, 14, 14, "#a69880")
    : path("M266 217 H534 L568 363 Q400 390 232 363Z", "url(#fabric)") + ellipse(400, 363, 168, 23, "#b7a78d"));
const bowl = (x, y, scale, fill) => group(path("M-150 0 Q-121 110 0 115 Q121 110 150 0Z", fill) + ellipse(0, 0, 150, 36, "#ac9d88"), `translate(${x} ${y}) scale(${scale})`);
const pen = (x, y, angle) => group(rect(-10, -125, 20, 220, 8, "url(#metal)") + path("M-10 94 L0 120 10 94Z", "url(#dark)") + line("M8 -105 H19 V-49"), `translate(${x} ${y}) rotate(${angle})`);
const mat = (rolled = false) => path("M167 332 L478 238 647 399 330 533Z", "url(#fabric)") +
  line("M196 339 L476 257 621 397 332 509Z") + (rolled ? path("M478 238 Q505 204 539 240 L661 371 Q679 411 647 424 L612 419Z", "url(#case)") : "");
const tag = () => group(rect(290, 275, 230, 300, 38, "url(#fabric)") + rect(320, 330, 170, 105, 12, "url(#ceramic)") +
  path("M371 278 V220 Q402 177 439 219 V278", "none", "#776b5b", 14), "rotate(-17 400 400)");

module.exports = {
  "hoodie": longShirt() + path("M300 220 Q274 139 337 118 Q400 95 463 118 Q526 139 500 220 L450 272 Q400 291 350 272Z", "url(#fabric)") +
    path("M325 212 Q313 147 400 144 Q487 147 475 212 L440 249 H360Z", "url(#dark)") +
    line("M328 421 Q400 437 472 421 L488 493 H312Z M360 258 V337 M440 258 V337"),
  "headphones": path("M229 408 V342 Q229 157 400 157 Q571 157 571 342 V408", "none", "#817968", 35) +
    path("M236 343 Q236 172 400 172 Q564 172 564 343", "none", "#e0d2bc", 18) +
    group(rect(198, 355, 92, 180, 40, "url(#ceramic)") + rect(264, 371, 35, 145, 16, "url(#fabric)"), "rotate(-10 250 440)") +
    group(rect(510, 355, 92, 180, 40, "url(#ceramic)") + rect(501, 371, 35, 145, 16, "url(#fabric)"), "rotate(10 550 440)"),
  "backpack": path("M290 268 Q265 159 400 159 Q535 159 510 268", "none", "#89765b", 23) +
    rect(245, 235, 310, 357, 95, "url(#fabric)") + rect(276, 385, 248, 166, 35, "url(#case)") +
    line("M258 361 Q400 308 542 361 M291 414 H510 M290 553 Q400 577 510 553"),
  "vase": path("M353 206 H447 L441 295 Q451 322 501 361 Q538 404 521 500 Q500 564 400 577 Q300 564 279 500 Q262 404 299 361 Q349 322 359 295Z", "url(#ceramic)") +
    ellipse(400, 206, 47, 13, "#b8aa94") + path("M317 381 Q290 449 320 512", "none", "#f1e5d1", 8),
  "kettle": path("M320 330 Q284 267 342 227 Q412 185 488 238 Q535 272 508 335", "none", "#59574c", 19) +
    path("M300 382 Q259 389 211 331 Q198 315 179 320 Q211 418 304 450Z", "url(#metal)") +
    path("M312 320 Q400 291 488 320 Q536 368 536 489 Q515 557 400 570 Q285 557 264 489 Q264 368 312 320Z", "url(#metal)") +
    ellipse(400, 319, 88, 19, "#82978a") + rect(374, 290, 52, 22, 9, "url(#dark)"),
  "stand": path("M196 485 L465 412 612 468 341 554Z", "url(#metal)") +
    path("M341 539 L465 290 503 303 379 550Z", "url(#metal)") +
    path("M222 322 L469 251 595 310 349 394Z", "url(#metal)") +
    path("M222 322 L224 338 349 412 595 326 595 310 349 394Z", "url(#case)") +
    line("M270 329 L451 278 M302 345 L482 294 M336 360 L517 309"),
  "mat": mat(true),
  "umbrella": group(path("M398 202 L271 505 Q281 551 400 577 Q519 551 529 505 L405 202Z", "url(#fabric)") +
    line("M397 229 L312 519 M400 229 V550 M405 229 L488 519 M279 498 Q400 539 521 498") +
    rect(382, 152, 36, 72, 12, "url(#dark)") + path("M417 163 Q492 115 501 173 Q509 215 421 190", "none", "#776b5b", 10), "rotate(19 400 400)"),
  "heavyweight-crew-tee": shirt(path("M350 229 Q400 295 450 229", "none", "#766956", 12)),
  "canvas-chore-jacket": longShirt() + jacketSeams,
  "linen-blend-shirt": longShirt() + path("M300 224 L355 300 400 257 445 300 500 224", "url(#ceramic)") + line("M400 258 V592 M458 342 H508 V399 H458Z"),
  "ribbed-merino-beanie": path("M235 436 Q224 205 400 201 Q575 205 565 436Z", "url(#fabric)") +
    rect(223, 409, 354, 110, 24, "url(#case)") + Array.from({length: 13}, (_, i) => line(`M${258+i*24} 421 v85`)).join(""),
  "relaxed-twill-trousers": pants(false),
  "cotton-lounge-shorts": pants(true) + line("M390 248 Q366 275 386 298 M410 248 Q435 275 413 302"),
  "pocket-bluetooth-speaker": group(speaker(false), "rotate(-13 400 400) scale(.95) translate(20 20)"),
  "usb-c-travel-charger": rect(276, 278, 248, 245, 48, "url(#ceramic)") + rect(322, 208, 27, 82, 8, "url(#metal)") + rect(450, 208, 27, 82, 8, "url(#metal)") + rect(353, 474, 94, 22, 10, "url(#dark)"),
  "braided-usb-c-cable": path("M254 281 C600 126 653 485 431 539 C199 592 117 362 326 331 C494 309 500 472 335 479", "none", "#8e806b", 19) +
    group(rect(222, 237, 48, 65, 13, "url(#metal)") + rect(230, 218, 32, 25, 9, "url(#dark)"), "rotate(35 246 260)") +
    rect(300, 463, 54, 29, 11, "url(#metal)"),
  "ambient-desk-speaker": speaker(true),
  "wireless-charging-pad": ellipse(400, 430, 218, 78, "url(#dark)") + ellipse(400, 413, 218, 78, "url(#fabric)") + ellipse(400, 413, 100, 36, "none"),
  "rechargeable-book-light": group(rect(345, 379, 113, 145, 20, "url(#dark)") + path("M400 385 Q280 295 434 220", "none", "#827663", 21) +
    rect(402, 189, 180, 52, 24, "url(#ceramic)"), "rotate(-15 400 400)"),
  "zip-utility-pouch": group(pouch(), "rotate(-12 400 400)"),
  "foldaway-shopping-tote": path("M232 292 H568 L537 588 Q400 616 263 588Z", "url(#fabric)") +
    path("M310 301 Q285 156 400 155 Q515 156 490 301", "none", "#9c896d", 24) + line("M253 321 H547 M279 557 Q400 585 521 557"),
  "weekender-duffel": rect(145, 322, 510, 225, 85, "url(#fabric)") +
    path("M265 338 Q244 165 400 181 Q556 165 535 338", "none", "#8c7659", 28) + line("M180 354 H620 M269 329 V536 M531 329 V536"),
  "compact-crossbody": path("M230 330 Q205 132 425 159 Q643 181 566 360", "none", "#8c7659", 18) + pouch(220, 325, 360, 235),
  "travel-organizer-set": group(pouch(205, 224, 355, 150), "rotate(-8 400 300)") +
    group(pouch(255, 370, 355, 160), "rotate(8 400 450)") + pouch(180, 495, 270, 100),
  "slim-card-wallet": group(rect(247, 271, 305, 260, 23, "url(#case)") + line("M260 332 H540 M260 383 H540 M260 434 H540"), "rotate(-13 400 400)"),
  "textured-cotton-throw": path("M205 290 L480 213 610 365 330 494Z", "url(#fabric)") +
    path("M330 494 L610 365 584 463 310 565Z", "url(#case)") +
    Array.from({length: 15}, (_, i) => line(`M${320+i*18} ${552-i*6} l-5 30`)).join(""),
  "woven-storage-basket": path("M201 336 Q400 265 599 336 L553 546 Q400 595 247 546Z", "url(#mesh)") +
    ellipse(400, 335, 199, 53, "url(#case)") + ellipse(400, 335, 165, 34, "#9b866b") +
    path("M219 346 Q141 257 220 264 M581 346 Q659 257 580 264", "none", "#8d7658", 16),
  "linen-cushion-cover": path("M218 232 Q400 264 582 232 Q552 402 584 565 Q400 540 216 565 Q246 400 218 232Z", "url(#fabric)") +
    path("M237 252 Q400 278 562 252 Q536 400 563 545 Q400 520 237 545 Q260 400 237 252Z", "none", "#b9a78d", 3),
  "oak-catchall-tray": path("M161 352 L472 257 644 411 329 531Z", "url(#case)") +
    path("M192 352 L466 276 606 405 331 503Z", "url(#fabric)") + line("M212 359 L465 290 583 402 335 486Z"),
  "block-table-lamp": lamp(false),
  "cotton-bath-mat": mat(false) + line("M227 350 L478 280 590 390 334 483Z"),
  "stacking-stoneware-mugs": cup(340, 420, 1.2) + cup(495, 490, .9),
  "end-grain-prep-board": group(rect(179, 249, 430, 298, 30, "url(#case)") +
    path("M204 273 H584 V521 H204Z", "none", "#8e7454", 5) +
    Array.from({length: 8}, (_, i) => line(`M${220+i*48} 280 V510`)).join(""), "rotate(-12 400 400)"),
  "nested-mixing-bowls": bowl(400, 388, 1.55, "url(#metal)") + bowl(400, 368, 1.1, "url(#metal)") + bowl(400, 351, .7, "url(#metal)"),
  "everyday-dinner-plate-set": [0,1,2,3].map(i => ellipse(370+i*13, 440-i*21, 174, 66, "url(#ceramic)") +
    ellipse(370+i*13, 440-i*21, 135, 46, "none")).join(""),
  "glass-pantry-jars": [0,1,2].map(i => group(rect(215+i*125, 315-i*21, 108, 202, 20, "url(#ceramic)") +
    rect(210+i*125, 296-i*21, 118, 30, 10, "url(#case)"), "rotate(-3 400 400)")).join(""),
  "woven-table-runner": path("M130 368 L508 232 670 400 288 548Z", "url(#fabric)") +
    Array.from({length: 15}, (_, i) => line(`M${287+i*24} ${546-i*9} l14 18`)).join(""),
  "wool-felt-desk-mat": mat(false),
  "hardcover-grid-notebook": group(rect(263, 215, 274, 382, 18, "url(#fabric)") +
    rect(281, 228, 244, 346, 12, "url(#case)") + line("M298 235 V566"), "rotate(-12 400 400)"),
  "modular-desk-organizer": [0,1,2].map(i => group(path("M184 357 L473 277 612 369 316 467Z", "url(#case)") +
    line("M201 360 L473 291 587 370 317 450Z"), `translate(0 ${i*42})`)).reverse().join(""),
  "aluminum-gel-pen-set": pen(335, 392, 28) + pen(465, 410, 28),
  "cable-management-clips": [0,1,2,3,4,5].map(i => group(rect(260+(i%3)*100, 299+Math.floor(i/3)*110, 72, 68, 18, "url(#dark)") +
    path(`M${279+(i%3)*100} ${317+Math.floor(i/3)*110} q16 32 32 0`, "none", "#a79a85", 8), "rotate(-12 400 400)")).join(""),
  "adjustable-task-light": lamp(true),
  "fabric-resistance-bands": [0,1,2].map(i => path(`M${196+i*28} ${330+i*65} q170 -125 350 -17 q-175 125 -350 17Z`, "url(#fabric)") +
    path(`M${218+i*28} ${329+i*65} q145 -89 302 -15 q-153 87 -302 15Z`, "url(#bg)")).join(""),
  "insulated-training-bottle": path("M350 245 H450 L465 308 V565 Q400 602 335 565 V308Z", "url(#metal)") +
    rect(345, 217, 110, 45, 15, "url(#dark)") + path("M368 219 Q350 155 400 151 Q450 155 433 219", "none", "#665e50", 15),
  "adjustable-jump-rope": path("M290 354 C112 474 240 614 416 551 C625 473 571 283 462 310", "none", "#85745e", 10) +
    group(rect(257, 244, 46, 141, 19, "url(#dark)"), "rotate(25 280 310)") +
    group(rect(438, 212, 46, 141, 19, "url(#dark)"), "rotate(-30 460 280)"),
  "recovery-massage-ball": ellipse(400, 408, 157, 157, "url(#fabric)") +
    Array.from({length: 5}, (_, i) => path(`M${275+i*24} 312 Q400 ${350+i*14} ${525-i*24} 312`, "none", "#9e8a72", 3)).join(""),
  "quick-dry-gym-towel": path("M216 274 L480 215 595 333 331 427Z", "url(#fabric)") +
    path("M331 427 L595 333 576 457 308 551Z", "url(#case)") + line("M234 287 L475 233 568 325 330 408Z"),
  "training-grip-socks": [0,1].map(i => group(path("M-42 -138 H42 V12 Q112 34 101 79 Q92 114 35 104 L-54 68 Q-83 47 -42 12Z", "url(#fabric)") +
    line("M-41 -105 H41 M-41 -88 H41 M-41 -71 H41"), `translate(${340+i*135} ${396+i*35}) rotate(-14)`)).join(""),
  "travel-grooming-case": group(pouch(172, 277, 456, 265) + line("M195 333 Q400 309 607 333"), "rotate(-10 400 400)"),
  "reusable-cutlery-kit": group(rect(-10, -15, 20, 140, 8, "url(#metal)") + path("M-10 -15 V-121 Q30 -90 22 -15Z", "url(#metal)"), "translate(305 400) rotate(-12)") + path("M385 277 V485 M365 278 V333 Q385 352 405 333 V278 M385 278 V326", "none", "#8c8271", 9) +
    path("M468 284 Q520 280 520 322 Q520 352 490 358 L490 507", "none", "#8c8271", 13),
  "luggage-identification-tag": tag(),
};
