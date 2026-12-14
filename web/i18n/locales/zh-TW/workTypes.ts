import type workTypes from "../en/workTypes";

export default {
  workTypeHint: "（你可以讓 AI 自動規劃團隊的工作類型！）",
  editType: "編輯類型",
  newType: "新增類型",
  duplicateType: "這個 ID 已有人使用。請換一個 ID 或編輯現有類型。",
  typeName: "類型名稱",
  typeExample: "例如，設計審查",
  typeIcon: "圖示",
  iconNames: {
    search: "搜尋", clipboard: "檢查清單", code: "程式碼", rocket: "火箭",
    pen: "筆", megaphone: "擴音器", palette: "調色盤", chart: "圖表",
    tag: "標籤", file: "文件", compass: "指南針", flag: "旗幟",
    layers: "圖層", wrench: "扳手", messages: "訊息", calendar: "日曆",
  },
  typeKey: "工作類型 ID",
  keyFormat: "請輸入 1–80 個小寫英文字母、數字、底線或連字號，以字母或數字開頭。",
  keyHint: "AI 員工用這個 ID 區分工作類型。同一群組內不可重複，建立後無法修改。",
  fixedKeyHint: "ID 建立後無法修改，重新命名也不會改變 ID。",
  enableType: "啟用此類型",
  disabled: "已停用",
  edit: "編輯",
} satisfies typeof workTypes;
