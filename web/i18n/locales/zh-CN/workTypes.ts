import type workTypes from "../en/workTypes";

export default {
  workTypeHint: "（你可以让 AI 自动规划团队的工作类型！）",
  editType: "编辑类型",
  newType: "新增类型",
  duplicateType: "这个 ID 已被使用。请换一个 ID，或编辑已有类型。",
  typeName: "类型名称",
  typeExample: "例如，设计评审",
  typeIcon: "图标",
  iconNames: {
    search: "搜索", clipboard: "检查清单", code: "代码", rocket: "火箭",
    pen: "笔", megaphone: "扩音器", palette: "调色板", chart: "图表",
    tag: "标签", file: "文档", compass: "指南针", flag: "旗帜",
    layers: "图层", wrench: "扳手", messages: "消息", calendar: "日历",
  },
  typeKey: "工作类型 ID",
  keyFormat: "1 至 80 位小写字母、数字、下划线或连字符，以字母或数字开头",
  keyHint: "AI 员工用这个 ID 区分工作类型。同一业务组内不能重复，创建后不能修改。",
  fixedKeyHint: "ID 创建后不能修改，类型改名后仍沿用这个 ID。",
  enableType: "启用此类型",
  disabled: "已停用",
  edit: "编辑",
} satisfies typeof workTypes;
