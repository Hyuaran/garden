import { useLayoutEffect, useRef, useState } from "react";
import type { PolicyVersion } from "@/lib/bud/crew-policy";
import styles from "./crew-policy.module.css";

const money = (amount: number) => "¥" + amount.toLocaleString("ja-JP");

function Lines({ lines }: { lines: string[] }) {
  return lines.map((line, index) => <p key={index}>{line}</p>);
}

function PosterBox({ lines }: { lines: string[] }) {
  const [title, ...body] = lines;
  return <div className={styles.box}><h4>{title}</h4><Lines lines={body} /></div>;
}

function Awards({ title, headers, rows, referral }: {
  title: string; headers: string[]; rows: string[][]; referral?: boolean;
}) {
  return <table className={referral ? styles.referral : styles.awards}>
    <caption>{title}</caption>
    <thead><tr>{headers.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map(([label, amount]) => <tr key={label}><td>{label}</td><td>{amount}</td></tr>)}</tbody>
  </table>;
}

// 紙の見た目は横幅 75rem で組み、画面が狭いときは全体を縮めて収める（文字が読めなくなる幅では縮めずに横へ流す）。
const MIN_SCALE = 0.6;
const PAPER_REM = 75;

function usePaperScale() {
  const frameRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const frame = frameRef.current, paper = paperRef.current;
    if (!frame || !paper || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      // 縮めたあとの幅で測ると縮め方が揺れるので、紙の元の幅（CSS の 75rem）で決める。
      const natural = PAPER_REM * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const next = natural > 0 ? Math.min(1, frame.clientWidth / natural) : 1;
      setScale(next >= MIN_SCALE ? next : 1);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  return { frameRef, paperRef, scale };
}

export default function PolicyPoster({ version }: { version: PolicyVersion }) {
  const { poster, calc } = version;
  const { frameRef, paperRef, scale } = usePaperScale();
  const { tossPerSale, closerPoints, presidentAwards, referral } = calc.incentives;
  const [tossTitle, tossAward, tossUnit, tossMoney, tossCount] = poster.toss;
  const [closerTitle, closerAward, presidentAward, points, placement, closerMoney] = poster.closer;
  const [referralTitle, referralAward, referralUnit, referralMoney, referralCount] = poster.referral;
  return <div ref={frameRef} className={styles.posterScroll} tabIndex={0} aria-label="掲示用の制度表">
    <article ref={paperRef} className={styles.paper} style={scale < 1 ? { zoom: scale } : undefined}>
      <div>
        <header className={styles.paperHeader}>
          <h2>{poster.title} <strong>{poster.edition}</strong> {poster.monthLabel}</h2>
          <div><div>{poster.revisedLabel}</div>{poster.revisedDate}　　{poster.reviser}</div>
        </header>
        <table className={styles.matrix} aria-label={poster.reviewTitle}>
          <colgroup><col className={styles.gradeCol} /><col className={styles.efficiencyCol} />
            {calc.ranks.map(rank => <col key={rank.id} />)}</colgroup>
          <thead>
            <tr><th colSpan={2} rowSpan={2} className={styles.matrixTitle}>{poster.reviewTitle}</th>
              {poster.groups.map(group => <th scope="colgroup" key={group.label} colSpan={group.span}>{group.label}</th>)}
            </tr>
            <tr>{calc.ranks.map(rank => <th key={rank.id} className={styles[rank.id]} scope="col">{rank.label}</th>)}</tr>
            <tr className={styles.wageBand}><th scope="col">{poster.gradeLabel}</th><th scope="col">{poster.efficiencyLabel}</th>
              {poster.wageLabels.map((wage, index) => <th key={calc.ranks[index].id}>{wage}</th>)}
            </tr>
          </thead>
          <tbody>{calc.closer.grades.map((grade, index) => <tr key={grade.id}>
            <th scope="row">{grade.id}</th>
            <td className={grade.min !== null && index < calc.closer.grades.length - 2 ? styles.threshold : undefined}>
              {grade.min === null ? calc.closer.grades[index - 1]?.min?.toFixed(2) + " 未満" : grade.min.toFixed(2) + " ～"}
            </td>
            {calc.ranks.map(rank => {
              const adjust = grade.adjustments[rank.id];
              return <td key={rank.id} className={adjust === null ? styles.empty : adjust === 0 ? styles.hold : undefined}>
                {adjust === null ? "" : adjust === 0 ? "現状維持" : Math.abs(adjust) + (adjust > 0 ? " 円Up" : " 円Down")}
              </td>;
            })}
          </tr>)}</tbody>
        </table>
        <div className={styles.leftNotes}><Lines lines={poster.notes} />
          <div className={styles.red}><Lines lines={poster.redNotes} /></div>
          <PosterBox lines={poster.contract} /><PosterBox lines={poster.startup} />
        </div>
      </div>
      <div className={styles.rightPaper}>
        <section><h3>{tossTitle}</h3>
          <div className={styles.tossAward}><Awards title={tossAward} headers={[tossUnit, tossMoney]} rows={[[tossCount, tossPerSale + "円"]]} />
            <Lines lines={poster.tossNotes} /></div>
        </section>
        <section><h3>{closerTitle}</h3>
          <div className={styles.paired}>
            <Awards title={closerAward} headers={[points, closerMoney]} rows={closerPoints.map(([point, amount]) => [point + "P", money(amount)])} />
            <Awards title={presidentAward} headers={[placement, closerMoney]} rows={presidentAwards.map((amount, index) => [index + 1 + "位", money(amount)])} />
          </div>
          <Lines lines={poster.closerNotes} />
        </section>
        <section>
          <img src={poster.referralImage} alt="お友達紹介キャンペーン" />
          <h3>{referralTitle}</h3>
          <Awards referral title={referralAward} headers={[referralUnit, referralMoney]} rows={[[referralCount, money(referral.amount)]]} />
          <Lines lines={poster.referralNotes} />
        </section>
      </div>
    </article>
  </div>;
}
