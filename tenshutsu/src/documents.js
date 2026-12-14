// 書類の生成。ときどき不穏な異変が混ざる（演出のみ）
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function reiwa(d) {
  return `令和${d.getFullYear() - 2018}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function randomBirth() {
  const y = 1965 + Math.floor(Math.random() * 40);
  const m = 1 + Math.floor(Math.random() * 12);
  const d = 1 + Math.floor(Math.random() * 28);
  const era = y >= 1989 ? `平成${y - 1988}` : `昭和${y - 1925}`;
  return `${era}年${m}月${d}日`;
}

function futureBirth() {
  const now = new Date();
  const y = now.getFullYear() + 1 + Math.floor(Math.random() * 3);
  return `令和${y - 2018}年${now.getMonth() + 1}月${now.getDate()}日`;
}

export function makeDocument(kind, playerName, oddChance = 0.45) {
  const today = reiwa(new Date());
  const odd = Math.random() < oddChance;
  const H = 'hand';
  const O = 'hand odd';
  switch (kind) {
    case 'form': {
      const v = odd ? pick(['name', 'dest', 'date']) : null;
      return {
        key: 'form',
        title: '転出届',
        odd,
        fields: [
          ['届出日', v === 'date' ? '令和　年　月　日（記入済）' : today, v === 'date' ? O : ''],
          ['氏名', v === 'name' ? playerName : '', v === 'name' ? O : H],
          ['現住所', '○○市本町一丁目一番', ''],
          ['転出先', v === 'dest' ? 'こちら側' : '', v === 'dest' ? O : H],
          ['転出予定日', v === 'dest' ? '本日' : '', v === 'dest' ? O : H],
          ['届出人', '本人', ''],
        ],
        foot: v === 'name' ? '※ 氏名欄は窓口でお渡しした時点で空欄です。' : '※ 太枠内をご記入ください。',
      };
    }
    case 'juminhyo': {
      const v = odd ? pick(['birth', 'rel', 'remark']) : null;
      return {
        key: 'juminhyo',
        title: '住民票の写し',
        odd,
        fields: [
          ['氏名', playerName, ''],
          ['生年月日', v === 'birth' ? futureBirth() : randomBirth(), v === 'birth' ? 'odd' : ''],
          ['住所', '○○市本町一丁目一番', ''],
          ['世帯主', playerName, ''],
          ['続柄', v === 'rel' ? '担当の者' : '本人', v === 'rel' ? 'odd' : ''],
          ['備考', v === 'remark' ? `${today} 17時15分 転出（予定）` : '', v === 'remark' ? 'odd' : ''],
        ],
        stamp: '○○市長印',
        foot: 'この写しは、住民票の原本と相違ないことを証明する。',
      };
    }
    case 'nozei': {
      const v = odd ? pick(['name', 'amount', 'year']) : null;
      return {
        key: 'nozei',
        title: '納税証明書',
        odd,
        fields: [
          ['納税義務者', v === 'name' ? 'あなた' : playerName, v === 'name' ? 'odd' : ''],
          ['年度', v === 'year' ? `令和${new Date().getFullYear() - 2017}年度（来年度）` : `令和${new Date().getFullYear() - 2018}年度`, v === 'year' ? 'odd' : ''],
          ['税目', '市民税・県民税', ''],
          ['未納額', v === 'amount' ? '０円（ただし、本日中）' : '０円', v === 'amount' ? 'odd' : ''],
        ],
        stamp: '○○市長印',
        foot: '上記のとおり証明します。',
      };
    }
    case 'kakunin': {
      const v = odd ? pick(['stamp', 'who']) : null;
      return {
        key: 'kakunin',
        title: '確認印',
        odd,
        fields: [
          ['確認事項', '転出に伴う福祉関係の手続き', ''],
          ['確認者', v === 'who' ? '担当の者' : '福祉課', v === 'who' ? 'odd' : ''],
          ['対象者', playerName, ''],
          ['確認日', today, ''],
        ],
        stamp: v === 'stamp' ? '受理済' : '確 認',
        foot: v === 'stamp' ? '※ まだ提出されていません。' : '',
      };
    }
    default:
      return null;
  }
}
