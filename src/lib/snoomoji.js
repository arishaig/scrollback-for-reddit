// Reddit chat's allowed reaction keys ("snoomoji"), extracted from the chat
// bundle (see docs/FINDINGS.md). The server rejects any other key. Images are
// served from https://i.redd.it/<key>.
(function (SB) {
  "use strict";
  const QUICK = [
    {"key": "foyijyyga7081.gif", "name": "upvote"},
    {"key": "jvuspmbga7081.gif", "name": "joy"},
    {"key": "8r21ukpfa7081.gif", "name": "care"},
    {"key": "2o3aooqfa7081.gif", "name": "wave"},
    {"key": "ytv3x0sfa7081.png", "name": "doge"},
  ];
  const ALL = [
    {"key": "mag7v6tfa7081.gif", "name": "cry"},
    {"key": "iuqmp7ufa7081.gif", "name": "disapproval"},
    {"key": "zn7iubvfa7081.gif", "name": "dizzy_face"},
    {"key": "qzl5vyxfa7081.gif", "name": "facepalm"},
    {"key": "mi2jolzfa7081.gif", "name": "feels_bad_man"},
    {"key": "k7ry7t1ga7081.gif", "name": "feels_good_man"},
    {"key": "tspuf53ga7081.gif", "name": "flip_out"},
    {"key": "evwks24ga7081.gif", "name": "flushed"},
    {"key": "dfxygs4ga7081.gif", "name": "give_upvote"},
    {"key": "ax7wu47ga7081.gif", "name": "grimacing"},
    {"key": "uy83aa8ga7081.gif", "name": "grin"},
    {"key": "t2r5xc9ga7081.gif", "name": "heart_eyes"},
    {"key": "sjs1a2fyt7081.gif", "name": "heart_eyes_rainbow"},
    {"key": "ksz4fmaga7081.gif", "name": "hug"},
    {"key": "mp9zclcga7081.gif", "name": "kissing_heart"},
    {"key": "9ut7iedga7081.gif", "name": "laughing"},
    {"key": "ul2w17ega7081.gif", "name": "money_face"},
    {"key": "0ku6twega7081.gif", "name": "neutral_face"},
    {"key": "cdnhvqfga7081.gif", "name": "no_mouth"},
    {"key": "b5s6cohga7081.gif", "name": "put_back"},
    {"key": "av9z8iiga7081.gif", "name": "rage"},
    {"key": "00brcfjga7081.gif", "name": "scream"},
    {"key": "pleyoikga7081.gif", "name": "shrug"},
    {"key": "m7uy86lga7081.gif", "name": "sleep"},
    {"key": "8kw138jyt7081.gif", "name": "slightly_smiling"},
    {"key": "wbrgz1nga7081.gif", "name": "smile"},
    {"key": "fsg2a1oga7081.gif", "name": "snoo"},
    {"key": "8zx5ixoga7081.gif", "name": "sob"},
    {"key": "t5bqwxdyt7081.gif", "name": "stuck_out_tongue"},
    {"key": "xjls1pqga7081.gif", "name": "sunglasses"},
    {"key": "7rc03trga7081.gif", "name": "surprise"},
    {"key": "d45pfmsga7081.gif", "name": "sweat"},
    {"key": "g6akcitga7081.gif", "name": "sweat_smile"},
    {"key": "t1djdguga7081.gif", "name": "table"},
    {"key": "19b5q4vga7081.gif", "name": "table_flip"},
    {"key": "4zhlw4iyt7081.gif", "name": "thinking_face_hmm"},
    {"key": "3s0glewga7081.gif", "name": "thumbs_down"},
    {"key": "7url39xga7081.gif", "name": "thumbs_up"},
    {"key": "d2kn6yxga7081.gif", "name": "trollface"},
    {"key": "3i2arwzga7081.gif", "name": "wink"},
    {"key": "79opsq0ha7081.gif", "name": "yummy"},
  ];
  const url = (key) => `https://i.redd.it/${key}`;
  const byKey = new Map([...QUICK, ...ALL].map((r) => [r.key, r]));
  SB.snoomoji = { QUICK, ALL, url, get: (key) => byKey.get(key) };
  if (typeof module !== "undefined") module.exports = SB;
})(globalThis.SB || (globalThis.SB = {}));
