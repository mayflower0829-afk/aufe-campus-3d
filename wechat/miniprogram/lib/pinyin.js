'use strict';

// 楼名/标签里出现过的汉字 → 拼音（去声调）。只收实际用到的字，避免整张拼音表进包。
// 用 macOS Foundation 的 toLatin 转写生成，多音字按校园用法校正（行 xing、幢 zhuang）。
const PINYIN = { 一:'yi', 与:'yu', 业:'ye', 东:'dong', 中:'zhong', 主:'zhu', 义:'yi', 之:'zhi', 习:'xi', 书:'shu', 二:'er', 交:'jiao', 产:'chan', 人:'ren', 代:'dai', 仪:'yi', 住:'zhu', 体:'ti', 侧:'ce', 保:'bao', 停:'ting', 像:'xiang', 儿:'er', 克:'ke', 入:'ru', 公:'gong', 内:'nei', 前:'qian', 办:'ban', 务:'wu', 动:'dong', 勤:'qin', 北:'bei', 区:'qu', 医:'yi', 升:'sheng', 南:'nan', 博:'bo', 卫:'wei', 厅:'ting', 发:'fa', 口:'kou', 台:'tai', 号:'hao', 合:'he', 后:'hou', 告:'gao', 园:'yuan', 国:'guo', 图:'tu', 圆:'yuan', 地:'de', 场:'chang', 坛:'tan', 坪:'ping', 堂:'tang', 塑:'su', 塘:'tang', 处:'chu', 大:'da', 天:'tian', 女:'nu', 学:'xue', 实:'shi', 室:'shi', 家:'jia', 宿:'su', 少:'shao', 层:'ceng', 工:'gong', 市:'shi', 幢:'zhuang', 干:'gan', 幼:'you', 广:'guang', 应:'ying', 弘:'hong', 形:'xing', 彩:'cai', 径:'jing', 待:'dai', 德:'de', 心:'xin', 思:'si', 慎:'shen', 慧:'hui', 房:'fang', 报:'bao', 排:'pai', 操:'cao', 收:'shou', 政:'zheng', 教:'jiao', 数:'shu', 文:'wen', 新:'xin', 旁:'pang', 旗:'qi', 明:'ming', 景:'jing', 服:'fu', 朗:'lang', 术:'shu', 机:'ji', 林:'lin', 架:'jia', 标:'biao', 栋:'dong', 校:'xiao', 核:'he', 梅:'mei', 棚:'peng', 楼:'lou', 毛:'mao', 水:'shui', 求:'qiu', 法:'fa', 活:'huo', 浴:'yu', 湖:'hu', 源:'yuan', 炉:'lu', 物:'wu', 现:'xian', 球:'qiu', 理:'li', 生:'sheng', 用:'yong', 田:'tian', 电:'dian', 疗:'liao', 真:'zhen', 研:'yan', 礼:'li', 社:'she', 科:'ke', 究:'jiu', 空:'kong', 笃:'du', 第:'di', 算:'suan', 篮:'lan', 系:'xi', 红:'hong', 练:'lian', 统:'tong', 综:'zong', 绿:'lu', 羽:'yu', 老:'lao', 育:'yu', 致:'zhi', 舍:'she', 艺:'yi', 花:'hua', 苑:'yuan', 荆:'jing', 荷:'he', 行:'xing', 西:'xi', 观:'guan', 计:'ji', 识:'shi', 读:'du', 课:'ke', 购:'gou', 超:'chao', 车:'che', 迎:'ying', 运:'yun', 近:'jin', 远:'yuan', 通:'tong', 邮:'you', 部:'bu', 锅:'guo', 门:'men', 附:'fu', 院:'yuan', 雅:'ya', 雕:'diao', 露:'lu', 食:'shi', 餐:'can', 饮:'yin', 馆:'guan', 马:'ma', 验:'yan', 高:'gao' };

// 楼名转拼音检索键：full 连写全拼，abbr 每字首字母；字母/数字原样保留，其余符号忽略。
function pinyinKey(text) {
  let full = '', abbr = '';
  for (const ch of String(text || '')) {
    const py = PINYIN[ch];
    if (py) { full += py; abbr += py[0]; continue; }
    const c = ch.toLowerCase();
    if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) { full += c; abbr += c; }
  }
  return {full, abbr};
}

module.exports = {pinyinKey};
