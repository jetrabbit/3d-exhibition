// ───────── 參觀心得問卷設定 ─────────
// 建立問卷的方法見 survey/README.md（執行 survey/create-form.gs 會自動建好表單並印出下面兩個值）。
export const SURVEY = {
  // Google 表單的填答網址（…/viewform）。留空時「參觀完畢」畫面會提示問卷尚未設定。
  url: 'https://docs.google.com/forms/d/e/1FAIpQLSfWsOt7ZK6j74l3ZMTZpg40F-K-_M5j1bt6dX3sxCPAGXQWKA/viewform',
  // 「參觀紀錄」題目的預填欄位，例如 'entry.123456789'。留空則不自動帶入參觀紀錄。
  visitedEntry: 'entry.161145398',
};

// 組出要開啟的問卷網址；有設定 visitedEntry 時，把參觀紀錄預填進去
export function surveyUrl(record) {
  if (!SURVEY.url) return '';
  if (!SURVEY.visitedEntry || !record) return SURVEY.url;
  const u = new URL(SURVEY.url);
  u.searchParams.set('usp', 'pp_url');
  u.searchParams.set(SURVEY.visitedEntry, record);
  return u.toString();
}
