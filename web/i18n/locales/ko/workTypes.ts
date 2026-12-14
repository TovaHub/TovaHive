import type workTypes from "../en/workTypes";

export default {
  workTypeHint: "(AI에게 팀의 업무 유형을 정해 달라고 요청할 수 있어요.)",
  editType: "유형 편집",
  newType: "유형 추가",
  duplicateType: "이미 사용 중인 ID입니다. 다른 ID를 입력하거나 기존 유형을 편집하세요.",
  typeName: "유형 이름",
  typeExample: "예시 디자인 검토",
  typeIcon: "아이콘",
  iconNames: {
    search: "검색", clipboard: "체크리스트", code: "코드", rocket: "로켓",
    pen: "펜", megaphone: "확성기", palette: "팔레트", chart: "차트",
    tag: "태그", file: "문서", compass: "나침반", flag: "깃발",
    layers: "레이어", wrench: "렌치", messages: "메시지", calendar: "달력",
  },
  typeKey: "업무 유형 ID",
  keyFormat: "영문 소문자, 숫자, 밑줄, 하이픈을 사용해 1~80자로 입력하세요. 첫 글자는 영문 소문자나 숫자여야 합니다.",
  keyHint: "AI 직원이 업무를 기록할 때 사용합니다. 그룹 내에서 고유해야 하며 생성 후에는 변경할 수 없습니다.",
  fixedKeyHint: "유형 이름을 바꿔도 ID는 유지됩니다.",
  enableType: "이 유형 사용",
  disabled: "비활성화됨",
  edit: "편집",
} satisfies typeof workTypes;
