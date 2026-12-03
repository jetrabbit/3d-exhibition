/**
 * ELYSIUM 虛擬策展｜參觀心得問卷 —— 一鍵建立 Google 表單
 *
 * 用法：
 *   1. 打開 https://script.google.com → 新專案
 *   2. 把這整個檔案貼上（取代預設內容）→ 儲存
 *   3. 上方函式選單選 createSurvey → 執行（第一次會要求授權 Google 表單權限）
 *   4. 執行完畢後到「執行紀錄」複製印出的 url 與 visitedEntry，貼到 js/survey.js
 *
 * 表單會建立在你的 Google 雲端硬碟根目錄，之後可以在 Google 表單介面上自由修改。
 */
function createSurvey() {
  var form = FormApp.create('ELYSIUM 虛擬策展｜參觀心得問卷');
  form
    .setDescription(
      '感謝您參觀「ELYSIUM：一座世界的背景故事」3D 虛擬策展！\n' +
      '本問卷約需 3–5 分鐘，採匿名填寫，結果僅作為課程期末成果的回饋與改進參考。'
    )
    .setProgressBar(true)
    .setCollectEmail(false)
    .setAllowResponseEdits(false)
    .setConfirmationMessage('已收到您的參觀心得，謝謝您走完這趟瑞瓦肖之旅。');

  var AGREE = ['非常不同意', '不同意', '普通', '同意', '非常同意'];

  // ── 第 1 頁：關於您 ──
  form.addSectionHeaderItem().setTitle('一、關於您');

  form.addMultipleChoiceItem()
    .setTitle('您的身分')
    .setChoiceValues(['同課程學生', '其他學生', '教師／助教', '一般觀眾'])
    .showOtherOption(true)
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('參觀前，您對《Disco Elysium》的了解程度')
    .setChoiceValues(['玩過且破關', '玩過但未破關', '沒玩過，但聽過或看過相關內容', '完全沒聽過'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('您主要使用的裝置')
    .setChoiceValues(['電腦', '平板', '手機'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('您主要使用的參觀視角')
    .setChoiceValues(['第一人稱', '2.5D 視角', '兩者都有使用'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('您的參觀方式')
    .setChoiceValues(['跟著自動導覽', '自由漫遊', '兩者都有'])
    .setRequired(true);

  var visited = form.addTextItem()
    .setTitle('參觀紀錄')
    .setHelpText('由展場自動帶入（瀏覽展品數與停留時間），請勿修改；若為空白可略過。');

  // ── 第 2 頁：展覽體驗 ──
  form.addPageBreakItem().setTitle('二、展覽體驗');

  form.addGridItem()
    .setTitle('請就以下敘述選擇您的同意程度')
    .setRows([
      '策展主題「重新認識一個世界」清楚易懂',
      '三個展廳（世界 → 歷史 → 馬汀內斯）的動線安排合理',
      '展品文字內容易於理解，未玩過遊戲也看得懂',
      '對話式的展品介面（技能肖像、擲骰檢定）讓參觀更有趣',
      '3D 展場的視覺與音效營造出遊戲世界的氛圍',
      '移動、轉視角、小地圖等操作容易上手',
      '網頁載入速度與畫面流暢度令人滿意'
    ])
    .setColumns(AGREE)
    .setRequired(true);

  // ── 第 3 頁：內容收穫 ──
  form.addPageBreakItem().setTitle('三、內容收穫');

  form.addMultipleChoiceItem()
    .setTitle('印象最深刻的展廳')
    .setChoiceValues([
      'HALL I 世界：島嶼與灰域',
      'HALL II 歷史：無罪者與革命',
      'HALL III 馬汀內斯：此時此地'
    ])
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle('最喜歡的展品（可複選，最多 3 件）')
    .setChoiceValues([
      '01 序言：歡迎來到 Elysium',
      '02 七座島：Isola',
      '03 灰域：世界之間的虛無',
      '04 灰域曝露',
      '05 飛行器：穿越灰域的方法',
      '06 灰域學與無線電中繼站',
      '07 多洛雷斯·迪與新新世界',
      '08 殖民地與王國',
      "09 '02｜三月法令與公社",
      "10 '08｜致命一擊行動",
      "11 約 '10｜投降",
      "12 '20s–'40s｜佔領區",
      "13 '51｜現在",
      '14 無罪者：歷史的化身',
      '15 多洛雷斯·迪',
      '16 公社的旗幟',
      '17 聯軍',
      '18 馬汀內斯區',
      '19 案件檔案：後院的吊屍',
      '20 警探與搭檔',
      '21 RCM：瑞瓦肖市民民兵',
      '22 碼頭工會與罷工',
      '23 旋轉襤褸旅館'
    ])
    .setValidation(FormApp.createCheckboxValidation().requireSelectAtMost(3).build());

  form.addScaleItem()
    .setTitle('參觀後，您對 Elysium 世界觀的理解程度')
    .setBounds(1, 5)
    .setLabels('仍然一頭霧水', '能向別人介紹')
    .setRequired(true);

  form.addScaleItem()
    .setTitle('參觀後，您想要（再）玩《Disco Elysium》的意願')
    .setBounds(1, 5)
    .setLabels('完全不想', '非常想')
    .setRequired(true);

  // ── 第 4 頁：參觀心得 ──
  form.addPageBreakItem().setTitle('四、參觀心得');

  form.addScaleItem()
    .setTitle('整體而言，您對本次虛擬策展的滿意度')
    .setBounds(1, 10)
    .setLabels('非常不滿意', '非常滿意')
    .setRequired(true);

  form.addParagraphTextItem()
    .setTitle('請分享您的參觀心得')
    .setHelpText('例如：印象最深的一段內容、讓您驚訝或有共鳴的地方、對這個世界的新認識。')
    .setRequired(true);

  form.addParagraphTextItem()
    .setTitle('對展覽內容、介面或操作的建議（選填）');

  // ── 取得網址與「參觀紀錄」的預填欄位 ──
  var prefilled = form.createResponse()
    .withItemResponse(visited.createResponse('X'))
    .toPrefilledUrl();
  var m = prefilled.match(/(entry\.\d+)=/);

  Logger.log('編輯網址：' + form.getEditUrl());
  Logger.log('↓ 把下面兩行貼到 js/survey.js ↓');
  Logger.log("url: '" + form.getPublishedUrl() + "',");
  Logger.log("visitedEntry: '" + (m ? m[1] : '') + "',");
}
