const STOP = new Set('the a an and or but of to in on at for with by from as is was were be been it its this that these those he she they them his her their you your i we us not no so if then than there here'.split(' '));
const tok = (s: string) => s.toLowerCase().match(/[a-z']+/g) ?? [];

export interface EvalScores {
  grounding: number;
  spread: number;
  repetition: number;
  words: number;
}

/** Automated PROXIES (not a substitute for human faithfulness review). */
export function scoreSummary(summary: string, source: string, chapterBodies: string[]): EvalScores {
  const src = new Set(tok(source));
  const st = tok(summary).filter(w => !STOP.has(w));
  const grounding = st.length ? st.filter(w => src.has(w)).length / st.length : 0;

  const sumSet = new Set(tok(summary));
  let covered = 0;
  for (const body of chapterBodies) {
    const cw = [...new Set(tok(body).filter(w => !STOP.has(w) && w.length > 4))].slice(0, 40);
    if (cw.some(w => sumSet.has(w))) covered++;
  }
  const spread = chapterBodies.length ? covered / chapterBodies.length : 0;

  const sentences = summary.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const seen = new Set<string>();
  let dup = 0;
  for (const s of sentences) {
    const k = s.toLowerCase();
    if (seen.has(k)) dup++;
    seen.add(k);
  }
  const repetition = sentences.length ? dup / sentences.length : 0;

  return { grounding, spread, repetition, words: tok(summary).length };
}