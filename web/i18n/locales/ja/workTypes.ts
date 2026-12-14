import type workTypes from "../en/workTypes";

export default {
  workTypeHint: "（チームの作業の種類を AI に提案してもらえます）",
  editType: "種類を編集",
  newType: "種類を追加",
  duplicateType: "この ID は使用中です。別の ID を入力するか、既存の種類を編集してください。",
  typeName: "種類の名前",
  typeExample: "例：デザインレビュー",
  typeIcon: "アイコン",
  iconNames: {
    search: "検索", clipboard: "チェックリスト", code: "コード", rocket: "ロケット",
    pen: "ペン", megaphone: "メガホン", palette: "パレット", chart: "グラフ",
    tag: "タグ", file: "書類", compass: "コンパス", flag: "旗",
    layers: "レイヤー", wrench: "レンチ", messages: "メッセージ", calendar: "カレンダー",
  },
  typeKey: "作業の種類の ID",
  keyFormat: "小文字の英字、数字、下線、ハイフンを1～80文字で入力し、先頭は英数字にしてください。",
  keyHint: "AI スタッフが作業を記録するときに使います。グループ内で重複しない ID を入力してください。作成後は変更できません。",
  fixedKeyHint: "種類の名前を変えても ID は変わりません。",
  enableType: "この種類を有効にする",
  disabled: "無効",
  edit: "編集",
} satisfies typeof workTypes;
