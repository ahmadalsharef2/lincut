// shared/catalog/emoji.ts — W3. Curated emoji for the Stickers tab (SPEC §15.5), rendered with Noto Color Emoji.
import type { EmojiCategory, EmojiDef } from './types.ts';

export const EMOJI_CATEGORIES: readonly { id: EmojiCategory; name: string; icon: string }[] = [
  { id: 'smileys', name: 'Smileys', icon: '😀' },
  { id: 'gestures', name: 'Gestures', icon: '👍' },
  { id: 'hearts', name: 'Hearts', icon: '❤️' },
  { id: 'animals', name: 'Animals', icon: '🐶' },
  { id: 'food', name: 'Food', icon: '🍕' },
  { id: 'travel', name: 'Travel', icon: '✈️' },
  { id: 'activities', name: 'Activities', icon: '⚽' },
  { id: 'objects', name: 'Objects', icon: '💡' },
  { id: 'symbols', name: 'Symbols', icon: '✨' },
];

// "char keyword keyword|char keyword…" per category (compact source; parsed once).
const RAW: Record<EmojiCategory, string> = {
  smileys: '😀 grin happy|😃 smile happy|😄 laugh smile|😁 beam grin|😆 laugh squint|😅 sweat relief|🤣 rofl laugh|😂 joy tears laugh|🙂 slight smile|🙃 upside down|😉 wink|😊 blush smile|😇 angel halo|🥰 love hearts|😍 heart eyes love|🤩 star struck wow|😘 kiss|😋 yum tasty|😛 tongue|😜 wink tongue crazy|🤪 zany crazy|🤑 money rich|🤗 hug|🤭 oops giggle|🤫 shush quiet|🤔 think hmm|😐 neutral meh|😑 expressionless|😶 silent|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace awkward|😌 relieved calm|😔 pensive sad|😪 sleepy|😴 sleep zzz|😷 mask sick|🤒 fever sick|🤢 nausea|🤮 vomit|🥵 hot|🥶 cold freezing|🥴 woozy dizzy|😵 dizzy|🤯 mind blown|🤠 cowboy|🥳 party celebrate|😎 cool sunglasses|🤓 nerd|🧐 monocle|😕 confused|😟 worried|😮 open mouth wow|😲 astonished|😳 flushed|🥺 pleading puppy|😢 cry sad|😭 sob crying|😱 scream fear|😖 confounded|😤 triumph huff|😡 angry rage|🤬 cursing|😈 devil|💀 skull dead|💩 poop|🤡 clown|👻 ghost boo|👽 alien|🤖 robot',
  gestures: '👍 thumbs up like yes|👎 thumbs down dislike|👏 clap applause|🙌 raise hands hooray|👐 open hands|🤲 palms up|🤝 handshake deal|🙏 pray thanks please|✌️ peace victory|🤞 fingers crossed luck|🤟 love you|🤘 rock metal|👌 ok perfect|🤌 pinched|👈 point left|👉 point right|👆 point up|👇 point down|☝️ index up|✋ hand stop|🤚 raised back|🖐️ hand fingers|🖖 vulcan|👋 wave hello bye|🤙 call me|💪 muscle strong|✍️ writing|🤳 selfie|💅 nails|👀 eyes look|👁️ eye|👂 ear|👃 nose|👄 lips mouth|🫶 heart hands|🫡 salute|🤷 shrug|🤦 facepalm|🙋 raise hand|🙆 ok gesture',
  hearts: '❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid arrow|💝 heart gift|💟 heart decoration|❤️‍🔥 heart fire|💋 kiss mark|💌 love letter|🌹 rose|💐 bouquet flowers|😻 cat heart eyes',
  animals: '🐶 dog puppy|🐱 cat kitten|🐭 mouse|🐹 hamster|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🙈 see no evil|🙉 hear no evil|🙊 speak no evil|🐔 chicken|🐧 penguin|🐦 bird|🐤 chick|🦆 duck|🦅 eagle|🦉 owl|🦇 bat|🐺 wolf|🐴 horse|🦄 unicorn|🐝 bee|🦋 butterfly|🐌 snail|🐞 ladybug|🐢 turtle|🐍 snake|🦖 dinosaur trex|🐙 octopus|🦀 crab|🐠 fish tropical|🐬 dolphin|🐳 whale|🦈 shark|🐊 crocodile|🦓 zebra|🦒 giraffe|🐘 elephant|🦘 kangaroo|🐾 paw prints',
  food: '🍎 apple|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🍒 cherries|🍑 peach|🥭 mango|🍍 pineapple|🥥 coconut|🥑 avocado|🍆 eggplant|🌶️ chili hot|🌽 corn|🥕 carrot|🍞 bread|🥐 croissant|🧀 cheese|🍳 egg cooking|🥞 pancakes|🥓 bacon|🍔 burger|🍟 fries|🍕 pizza|🌭 hotdog|🌮 taco|🌯 burrito|🥗 salad|🍝 pasta spaghetti|🍜 ramen noodles|🍣 sushi|🍤 shrimp|🍦 ice cream|🍩 donut|🍪 cookie|🎂 birthday cake|🍰 cake|🧁 cupcake|🍫 chocolate|🍬 candy|🍭 lollipop|🍿 popcorn|☕ coffee|🍵 tea|🧋 bubble tea|🥤 drink soda|🍺 beer|🍷 wine|🍾 champagne|🥂 cheers toast',
  travel: '🚗 car|🚕 taxi|🚌 bus|🏎️ race car|🚓 police|🚑 ambulance|🚒 fire engine|🚲 bike bicycle|🛵 scooter|🏍️ motorcycle|🚂 train|🚀 rocket launch|✈️ airplane flight|🚁 helicopter|⛵ sailboat|🚢 ship|⚓ anchor|🗺️ map|🧭 compass|🏔️ mountain|🌋 volcano|🏕️ camping|🏖️ beach|🏝️ island|🏠 house home|🏙️ city|🌃 night city|🌉 bridge|🗽 statue|🎡 ferris wheel|🎢 roller coaster|🌍 earth globe|🌙 moon|☀️ sun|⭐ star|🌟 glowing star|☁️ cloud|🌈 rainbow|⚡ lightning|❄️ snowflake|🔥 fire lit|💧 droplet|🌊 wave ocean|🌸 cherry blossom|🌻 sunflower|🌴 palm tree|🍁 maple leaf|🍀 clover luck',
  activities: '⚽ soccer football|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏓 ping pong|🏸 badminton|🥊 boxing|🥋 martial arts|⛳ golf|🎣 fishing|🏊 swimming|🏄 surfing|🚴 cycling|🏋️ weights gym|🧘 yoga|🏆 trophy winner|🥇 gold medal first|🥈 silver medal|🥉 bronze medal|🎖️ medal|🎮 game controller|🕹️ joystick|🎲 dice|♟️ chess|🎯 target bullseye|🎳 bowling|🎨 art palette|🎬 clapper film movie|🎤 microphone sing|🎧 headphones music|🎸 guitar|🎹 piano|🥁 drum|🎺 trumpet|🎻 violin|🎉 party popper tada|🎊 confetti|🎈 balloon|🎁 gift present|🎄 christmas tree|🎃 pumpkin halloween|🎆 fireworks|🎇 sparkler',
  objects: '📱 phone mobile|💻 laptop|⌨️ keyboard|🖥️ computer|📷 camera photo|📸 camera flash|🎥 movie camera|📹 video camera|📺 tv|📻 radio|⏰ alarm clock|⌛ hourglass|💡 idea bulb|🔦 flashlight|🕯️ candle|💰 money bag|💵 dollar cash|💳 credit card|💎 gem diamond|🔧 wrench|🔨 hammer|🛠️ tools|🔑 key|🔒 lock|🧲 magnet|🧪 test tube|🔭 telescope|🔬 microscope|💊 pill|🩹 bandage|📚 books|📖 book open|✏️ pencil|🖊️ pen|📝 memo note|📌 pin|📎 paperclip|✂️ scissors|📦 package box|✉️ envelope mail|📣 megaphone|🔔 bell|🎀 ribbon bow|👑 crown king queen|🕶️ sunglasses|👟 sneaker|👗 dress|🎒 backpack|☂️ umbrella|🛒 cart shopping',
  symbols: '✨ sparkles|💫 dizzy star|💥 boom collision|💢 anger|💦 sweat drops|💨 dash wind|💬 speech bubble|💭 thought bubble|🗯️ angry bubble|💤 zzz sleep|✅ check done|☑️ checkbox|✔️ check mark|❌ cross no|⭕ circle|❗ exclamation|❓ question|‼️ double exclamation|⁉️ interrobang|💯 hundred perfect|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🔺 triangle up|🔻 triangle down|🔶 diamond orange|🔷 diamond blue|➡️ arrow right|⬅️ arrow left|⬆️ arrow up|⬇️ arrow down|↗️ arrow up right|🔄 repeat|🔁 loop|▶️ play|⏸️ pause|⏹️ stop|⏩ fast forward|🔊 loud sound|🔇 mute|🎵 music note|🎶 notes music|➕ plus|➖ minus|✖️ multiply|♾️ infinity|💲 dollar sign|©️ copyright|™️ trademark|🆕 new|🆒 cool|🆗 ok|🆙 up|🔝 top|⚠️ warning|🚫 prohibited|☮️ peace|☯️ yin yang|♻️ recycle|🏁 checkered flag|🚩 red flag|🏳️‍🌈 rainbow flag',
};

function parse(): EmojiDef[] {
  const out: EmojiDef[] = [];
  for (const cat of Object.keys(RAW) as EmojiCategory[]) {
    for (const entry of RAW[cat].split('|')) {
      const parts = entry.trim().split(/\s+/);
      const char = parts.shift();
      if (char) out.push({ char, category: cat, keywords: parts });
    }
  }
  return out;
}

export const EMOJI: readonly EmojiDef[] = parse();
export const emojiInCategory = (c: EmojiCategory): EmojiDef[] => EMOJI.filter((e) => e.category === c);
export function searchEmoji(query: string): EmojiDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return EMOJI.slice();
  return EMOJI.filter((e) => e.char === q || e.keywords.some((k) => k.startsWith(q)) || e.category.startsWith(q));
}
export const EMOJI_FONT_FAMILY = 'Noto Color Emoji';
