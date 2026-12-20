// Bộ emoji cho ô chat (không dùng thư viện ngoài để bundle nhẹ). "Biểu tượng" là các emoji cỡ lớn
// hay dùng như nhãn dán: gửi riêng 1–3 emoji thì tin nhắn hiện cỡ lớn.
const split = (s) => [...new Intl.Segmenter('vi', { granularity: 'grapheme' }).segment(s.replace(/\s+/g, ''))].map((x) => x.segment);

export const EMOJI_GROUPS = [
  { key: 'smileys', label: 'Mặt cười', icon: '😀', items: split('😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗😚😙😋😛😜🤪😝🤑🤗🤭🤫🤔🤐🤨😐😑😶😏😒🙄😬😌😔😪🤤😴😷🤒🤕🤢🤮🥵🥶🥴😵🤯🤠🥳😎🤓🧐😕😟🙁😮😯😲😳🥺😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈👿💀💩🤡👻👽🤖') },
  { key: 'gestures', label: 'Cử chỉ', icon: '👍', items: split('👍👎👌🤌🤏✌️🤞🤟🤘🤙👈👉👆👇☝️✋🤚🖐️🖖👋🤝🙏✍️💪👏🙌👐🤲🫶💅🤳🦾🧠👀👁️👂👃👄💋') },
  { key: 'hearts', label: 'Tình cảm', icon: '❤️', items: split('❤️🧡💛💚💙💜🤎🖤🤍💔❣️💕💞💓💗💖💘💝💟♥️💯💢💥💫💦💨🕳️💬💭💤✨⭐🌟🔥🎉🎊🎈🎁🏆🥇🥈🥉🏅') },
  { key: 'school', label: 'Học tập', icon: '📚', items: split('📚📖📝✏️✒️🖊️🖍️📐📏📌📎🗂️📁📅📆🗓️📊📈📉🧮🔬🔭🧪🧫🧬💡🎓🏫🎒🖥️💻⌨️🖨️📱☎️⏰⌛⏳✅☑️✔️❌❎❓❗⚠️🔔📣') },
  { key: 'people', label: 'Con người', icon: '👨‍🏫', items: split('👶🧒👦👧🧑👱👨👩🧓👴👵👨‍🏫👩‍🏫🧑‍🏫👨‍🎓👩‍🎓🧑‍🎓👨‍👩‍👧👨‍👩‍👦👪🙋🙆🙅🤷🤦💁🙇🧑‍💻👨‍⚕️👩‍⚕️🧑‍🍳🦸🦹🧙🧚🎅🤶') },
  { key: 'nature', label: 'Thiên nhiên', icon: '🌸', items: split('🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🐤🦆🦉🐝🦋🐌🐞🐢🐍🐬🐳🐟🌸🌺🌻🌹🌷🌼🌱🌿🍀🍁🍂🌳🌴🌵🌈☀️🌤️⛅🌧️⛈️❄️☃️🌙⭐') },
  { key: 'food', label: 'Đồ ăn', icon: '🍜', items: split('🍎🍊🍋🍌🍉🍇🍓🍒🍑🥭🍍🥥🥝🍅🥑🌽🥕🍞🥐🧀🍳🥞🍔🍟🍕🌭🥪🌮🍜🍲🍛🍣🍱🥟🍤🍚🍙🍘🍢🍡🍧🍨🍦🥧🧁🍰🎂🍮🍭🍬🍫🍩🍪☕🍵🧋🥤🧃🍺') },
  { key: 'activity', label: 'Hoạt động', icon: '⚽', items: split('⚽🏀🏈⚾🎾🏐🏉🎱🏓🏸🥅🏒⛳🏹🎣🥊🥋🎽🛹⛸️🎿🏂🏋️🤸⛹️🤾🚴🏊🧗🎮🎲🧩♟️🎯🎳🎨🎭🎤🎧🎼🎹🥁🎷🎺🎸🎻🚗🚌🚲✈️🚀🏠🏖️⛰️🎡') },
];

export const STICKERS = split('👍❤️😂😍🥰😘😊🤗🥳🎉🎂🌹💯🔥👏🙏💪😭😢😡😱🤔😴😎🤩🥺😅🙌👋✅❌⭐🏆📚✏️');

/** Tin chỉ gồm 1–3 emoji (không chữ) → hiển thị cỡ lớn như nhãn dán. */
export function isJumboEmoji(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 40) return false;
  const parts = [...new Intl.Segmenter('vi', { granularity: 'grapheme' }).segment(t.replace(/\s+/g, ''))];
  return parts.length >= 1 && parts.length <= 3 && parts.every((p) => /\p{Extended_Pictographic}/u.test(p.segment));
}

const RECENT_KEY = 'tw.chat.recentEmoji';
export const recentEmoji = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, 24); } catch { return []; } };
export const pushRecentEmoji = (e) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, 24))); } catch { /* bỏ qua */ } };
