create table public.bud_crew_policy_versions (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  effective_month date not null unique check (extract(day from effective_month) = 1),
  revised_on date not null,
  reviser text not null,
  poster jsonb not null,
  calc jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid
);

create table public.bud_crew_base_wages (
  id uuid primary key default gen_random_uuid(),
  effective_from date not null unique,
  amount integer not null check (amount > 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid
);

alter table public.bud_crew_policy_versions enable row level security;
alter table public.bud_crew_base_wages enable row level security;
revoke all on public.bud_crew_policy_versions, public.bud_crew_base_wages from public, anon, authenticated;
grant select, insert, update, delete on public.bud_crew_policy_versions, public.bud_crew_base_wages to service_role;

insert into public.bud_crew_policy_versions (label, effective_month, revised_on, reviser, poster, calc)
values ('R8.12月度', '2026-12-01', '2026-12-11', '金',
$poster$
{
    "title":  "(株)リンクサポート　クルー人事制度",
    "edition":  "R8.12",
    "monthLabel":  "月度",
    "revisedLabel":  "改訂日",
    "revisedDate":  "令和8年12月11日",
    "reviser":  "改定者：金",
    "reviewTitle":  "◇ アルバイト時給 査定",
    "gradeLabel":  "ランク",
    "efficiencyLabel":  "時間効率",
    "groups":  [
                   {"label": "トス", "span": 1},
                   {"label": "トス/クローザー", "span": 1},
                   {"label": "クローザー", "span": 4}
               ],
    "wageLabels":  [
                       "1231円",
                       "1300円",
                       "1400円~1599円",
                       "1600円~1799円",
                       "1800円~1999円",
                       "2000円"
                   ],
    "notes":  [
                  "※　　基本時給は、雇用契約書に記載している通りである。",
                  "※　　昇給査定額は、インセンティブ扱いとする。　例）基本時給1231円、ゴールド1400円の場合、169円がインセンティブ",
                  "※　　インセンティブは、給与支払日に在籍していた場合支給する。",
                  "※　　昇給査定は、月間稼働時間60時間以上を査定対象とする。",
                  "　　　ただし、月間稼働時間60時間未満の場合でも60時間と仮定し昇給効率に達していた場合は査定対象とする。",
                  "※　　降給査定は、稼働時間に関係なく査定対象とする。",
                  "※　　時間効率 ＝ 付与P÷ 稼働時間",
                  "※　　クレーム等による通話音声提出の場合は、該当アポインターの当時獲得件数を当月からマイナスとする。",
                  "※　　上限2000円",
                  "※　　研修以降、ブロンズ～ブラックの間で時給査定が行われる"
              ],
    "redNotes":  [
                     "※　　ゴールド",
                     "　　　【昇格条件】クローザー内での昇降格は成績に応じ変動",
                     "　　　【降格条件】2ヵ月連続効率0.1未満の場合は計算月からシルバーへ降格",
                     "※　　シルバー",
                     "　　　【昇格条件】トス効率0.08もしくは、10成約達成の場合クローザーへ昇格",
                     "　　　【降格条件】",
                     "　　　1：シルバーでクローザーをしている者",
                     "　　　　　当月降格対象外で、猶予期間として2ヵ月設ける。3ヵ月目からトス専任へ降格とする。",
                     "　　　2：シルバーでトス専任の者",
                     "　　　　　効率0.08未満かつ、10成約未満が2ヵ月連続した場合はブロンズに降格とする。",
                     "※　　ブロンズ",
                     "　　　【昇格条件】トス効率0.08もしくは、10成約達成の場合シルバー（トス/クローザー兼任）もしくはゴールド（クローザー専任）へ昇格",
                     "　　　【降格条件】トス効率0.08未満かつ、10成約未満の場合は退職とする。"
                 ],
    "contract":  [
                     "◆契約更新、インセンティブ評価について",
                     "無断欠勤・事後連絡・遅刻・当日欠勤などは契約更新並びに、インセンティブ評価基準の中で1番重要視しております。",
                     "・以下の場合、上長判断により場合は更新不可とすることもある。",
                     "成績不振・勤怠不良・ 勤務姿勢の不良"
                 ],
    "startup":  [
                    "◆ヒュアラン・スタートアップキャンペーン",
                    "1500円スタート",
                    "・120hの研修期間は基本時給を1231円とし、追加でインセンティブとして269円支給する（合計1500円）。",
                    "（翌月末の給料支払い時点で在席していなければ基本時給のみ）",
                    "・月途中で稼働時間が120hに達した場合は、それ以降の月内の時間を時給1300円として計算する。",
                    "※時給をシルバーで計算するだけで、シルバーへの昇格は次月から"
                ],
    "toss":  [
                 "◇トス専任限定",
                 "件数インセンティブ",
                 "件数",
                 "イ ン セ ン テ ィ ブ",
                 "1成約ごと",
                 "1000円"
             ],
    "tossNotes":  [
                      "※　　クローザーは対象外とする。",
                      "※　　月末終了時点での残存している件数を実数としてカウントする。",
                      "※　　リトライステータスとなってる件数はマイナス計上とする。",
                      "※　　前確を通過すると1成約とカウントする。"
                  ],
    "closer":  [
                   "◇クローザー限定",
                   "件数インセンティブ",
                   "社長賞インセンティブ",
                   "件数",
                   "ランキング",
                   "イ ン セ ン テ ィ ブ"
               ],
    "closerNotes":  [
                        "※　　トスアップは対象外とし、クローザーが対象とする。",
                        "※　　社長賞インセンティブはクローザーのみではなく社員も対象とする。",
                        "※　　件数カウントは営業個人成績のみとし、紹介者ポイント・立ち上げポイント・前確ポイントは計上しないこととする。",
                        "※　　月間当月取消率20％以上　80％支給",
                        "※　　月間当月取消率25％以上　70％支給",
                        "※　　月間当月取消率30％以上　50％支給"
                    ],
    "referral":  [
                     "◇全従業員対象",
                     "紹介インセンティブ",
                     "紹介",
                     "イ ン セ ン テ ィ ブ",
                     "1名"
                 ],
    "referralNotes":  [
                          "☆10名紹介すれば、\\30,000×10名＝30万円☆",
                          "※　　紹介インセンティブお支払いは紹介者の入社月翌月末とする。",
                          "※　　紹介インセンティブお支払い日に在籍していた場合のみ満額の支払いとし、",
                          "　　　退職や連絡が取れない場合には￥5,000に減額し支払うものとする。",
                          "※　　紹介者が紹介し入社した者の[獲得件数×0.1]を件数が紹介した者にポイント計上"
                      ],
    "referralImage":  "/images/bud/crew-policy-referral-campaign.png"
}
$poster$::jsonb,
$calc$
{
  "ranks": [
    {
      "id": "bronze",
      "label": "ブロンズ",
      "min": 1231,
      "max": 1299,
      "reviewFloor": 1231
    },
    {
      "id": "silver",
      "label": "シルバー",
      "min": 1300,
      "max": 1399
    },
    {
      "id": "gold",
      "label": "ゴールド",
      "min": 1400,
      "max": 1599,
      "reviewFloor": 1400
    },
    {
      "id": "platinum",
      "label": "プラチナ",
      "min": 1600,
      "max": 1799
    },
    {
      "id": "diamond",
      "label": "ダイヤモンド",
      "min": 1800,
      "max": 1999
    },
    {
      "id": "black",
      "label": "ブラック",
      "min": 2000,
      "max": 2000
    }
  ],
  "closer": {
    "minHours": 60,
    "minWage": 1231,
    "maxWage": 2000,
    "grades": [
      {
        "id": "SSSS",
        "min": 0.29,
        "adjustments": {
          "bronze": null,
          "silver": null,
          "gold": null,
          "platinum": 200,
          "diamond": 150,
          "black": 100
        }
      },
      {
        "id": "SSS",
        "min": 0.26,
        "adjustments": {
          "bronze": null,
          "silver": null,
          "gold": 200,
          "platinum": 150,
          "diamond": 100,
          "black": 50
        }
      },
      {
        "id": "SS",
        "min": 0.23,
        "adjustments": {
          "bronze": null,
          "silver": 200,
          "gold": 150,
          "platinum": 100,
          "diamond": 50,
          "black": 0
        }
      },
      {
        "id": "S",
        "min": 0.2,
        "adjustments": {
          "bronze": 200,
          "silver": 150,
          "gold": 100,
          "platinum": 50,
          "diamond": 0,
          "black": -50
        }
      },
      {
        "id": "A",
        "min": 0.17,
        "adjustments": {
          "bronze": 150,
          "silver": 100,
          "gold": 50,
          "platinum": 0,
          "diamond": -50,
          "black": -75
        }
      },
      {
        "id": "B",
        "min": 0.15,
        "adjustments": {
          "bronze": 100,
          "silver": 50,
          "gold": 0,
          "platinum": -50,
          "diamond": -75,
          "black": -100
        }
      },
      {
        "id": "C",
        "min": 0.13,
        "adjustments": {
          "bronze": 50,
          "silver": 0,
          "gold": -50,
          "platinum": -75,
          "diamond": -100,
          "black": -125
        }
      },
      {
        "id": "D",
        "min": 0.1,
        "adjustments": {
          "bronze": 0,
          "silver": -50,
          "gold": -75,
          "platinum": -100,
          "diamond": -125,
          "black": -150
        }
      },
      {
        "id": "E",
        "min": null,
        "adjustments": {
          "bronze": -50,
          "silver": -75,
          "gold": -100,
          "platinum": -125,
          "diamond": -150,
          "black": -175
        }
      }
    ],
    "goldDemotion": {
      "belowEfficiency": 0.1,
      "months": 2,
      "firstGraceMonths": 2,
      "repeatGraceMonths": 0,
      "nextRank": "silver",
      "effective": "decisionMonth"
    }
  },
  "toss": {
    "pointsPerSale": 0.2,
    "fixedWages": {
      "bronze": 1231,
      "silver": 1300
    },
    "efficiency": 0.08,
    "sales": 10,
    "promotion": {
      "effective": "nextMonth",
      "rankByClosingRole": {
        "dual": "silver",
        "closer": "gold"
      }
    },
    "demotion": {
      "effective": "decisionMonth",
      "exclusiveMonths": 2,
      "exclusiveNextRank": "bronze",
      "dualGraceMonths": 2,
      "dualStartMonth": 3,
      "dualNextRole": "toss",
      "dualNextRank": "silver",
      "bronzeAction": "flagForSales"
    }
  },
  "incentives": {
    "tossPerSale": 1000,
    "closerPoints": [
      [
        60,
        60000
      ],
      [
        50,
        50000
      ],
      [
        40,
        30000
      ],
      [
        30,
        20000
      ],
      [
        20,
        5000
      ]
    ],
    "cancellation": [
      [
        0.3,
        0.5
      ],
      [
        0.25,
        0.7
      ],
      [
        0.2,
        0.8
      ]
    ],
    "presidentAwards": [
      50000,
      30000,
      20000,
      10000,
      5000
    ],
    "referral": {
      "amount": 30000,
      "payAfterMonths": 1,
      "payAtMonthEnd": true,
      "reducedAmount": 5000,
      "pointsFactor": 0.1
    },
    "startup": {
      "hours": 120,
      "targetWage": 1500,
      "remainderWage": 1300
    }
  },
  "attendanceMinutes": 30
}
$calc$::jsonb);

insert into public.bud_crew_base_wages (effective_from, amount, note)
values ('2026-12-01', 1231, 'R8.12月度の制度表のとおり');
