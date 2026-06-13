import fs from 'fs';

function parseSRT(content) {
  const entries = [];
  const blocks = content.trim().split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split('\n');
    if (lines.length >= 3) {
      const index = parseInt(lines[0]);
      const timeParts = lines[1].split(' --> ');
      const text = lines.slice(2).join('\n');
      entries.push({ index, start: timeParts[0], end: timeParts[1], text });
    }
  }
  return entries;
}

const breakOverrides = new Map([
  ["数字は、立場や経験、価値観に関係なく全員が同じ認識を持てる唯一の共通言語です。", 21],
  ["「今回はリストの作成までを私が担当し、アポ取りは営業部のAさんにお願いする、という認識で合っていますか？」と、", 38],
]);

function insertNaturalBreak(text, maxChars = 38) {
  if (breakOverrides.has(text)) {
    const bp = breakOverrides.get(text);
    return text.slice(0, bp) + '\n' + text.slice(bp);
  }
  const periodIdx = text.indexOf('。');
  if (periodIdx >= 0 && periodIdx < text.length - 1) {
    return text.slice(0, periodIdx + 1) + '\n' + text.slice(periodIdx + 1);
  }
  if (text.length <= maxChars) return text;
  const len = text.length;
  const lo = Math.floor(len * 0.25);
  const hi = Math.floor(len * 0.75);
  const mid = Math.floor(len / 2);
  function findNearest(pred) {
    let best = -1, bestDist = Infinity;
    for (let i = lo; i <= hi; i++) {
      if (pred(i)) { const d = Math.abs(i - mid); if (d < bestDist) { bestDist = d; best = i; } }
    }
    return best;
  }
  let pos = findNearest(i => text[i] === '、');
  if (pos >= 0) return text.slice(0, pos + 1) + '\n' + text.slice(pos + 1);
  const bracketCandidates = [];
  const trailingParticles = 'はがをにでものへと';
  for (let i = lo; i <= hi; i++) {
    if (text[i] === '」') {
      let end = i + 1;
      while (end < len && trailingParticles.includes(text[end])) {
        if (text[end] === 'と' && text[end + 1] === 'い') break;
        if (text[end] === 'で' && text[end + 1] === 'あ') break;
        end++;
      }
      bracketCandidates.push(end);
    }
    if (text[i] === '「' && i > 0) bracketCandidates.push(i);
  }
  const validBracket = bracketCandidates.filter(p => p >= lo && p <= hi);
  if (validBracket.length > 0) {
    validBracket.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
    return text.slice(0, validBracket[0]) + '\n' + text.slice(validBracket[0]);
  }
  pos = findNearest(i => text[i] === 'の' && text[i + 1] === 'か' && text[i + 2] === 'と');
  if (pos >= 0) return text.slice(0, pos + 2) + '\n' + text.slice(pos + 2);
  const strongP = new Set(['は', 'が', 'を']);
  pos = findNearest(i => strongP.has(text[i]));
  if (pos >= 0) return text.slice(0, pos + 1) + '\n' + text.slice(pos + 1);
  const teHelper = new Set(['い', 'く', 'き', 'お', 'あ', 'し']);
  pos = findNearest(i => text[i] === 'て' && !teHelper.has(text[i + 1]));
  if (pos >= 0) return text.slice(0, pos + 1) + '\n' + text.slice(pos + 1);
  const weakP = new Set(['に', 'で', 'も', 'の']);
  pos = findNearest(i => weakP.has(text[i]));
  if (pos >= 0) return text.slice(0, pos + 1) + '\n' + text.slice(pos + 1);
  return text.slice(0, mid) + '\n' + text.slice(mid);
}

const srt = fs.readFileSync('/Users/tamamasa/Documents/GitHub/remotion-training-video/input/narration.srt', 'utf-8');
const entries = parseSRT(srt);

// Check specific indices the user requested
const checkIndices = new Set([7, 18, 33, 50, 57, 80, 97, 118, 126, 130, 131, 161, 167, 172, 178, 187, 37, 96, 105, 55, 61, 142, 144, 147]);

for (const entry of entries) {
  const result = insertNaturalBreak(entry.text);
  if (result.includes('\n')) {
    const [line1, line2] = result.split('\n');
    const d1 = line1.replace(/。/g, '').length;
    const d2 = line2.replace(/。/g, '').length;
    const marker = checkIndices.has(entry.index) ? ' ★' : '';
    console.log(`#${String(entry.index).padStart(3)} [${entry.start}] (${entry.text.length}文字)${marker}`);
    console.log(`  L1(${String(d1).padStart(2)}): ${line1.replace(/。/g, '')}`);
    console.log(`  L2(${String(d2).padStart(2)}): ${line2.replace(/。/g, '')}`);
    console.log();
  }
}
