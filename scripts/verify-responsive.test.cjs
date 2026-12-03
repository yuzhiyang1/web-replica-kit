const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare } = require("./verify-responsive.cjs");

// 两边遇到同一故障也必须失败；比较结果相同本身不能证明交互正确。
function measured({ moved = true, x = 0, height = 900 } = {}) {
  return {
    errors: [],
    states: {
      scroll: {
        page: { height, scrollY: 0 },
        facts: { moved },
        nodes: {
          navbar: { rect: [x, 0, 400, 56], text: "Menu", style: ["fixed"] },
        },
      },
    },
  };
}

test("同一手势落点相差 341 px 时验收失败", () => {
  const a = measured(),
    b = measured();
  a.states.scroll.page.scrollY = 407;
  b.states.scroll.page.scrollY = 748;
  assert.equal(compare(a, b, ["scroll"]).pass, false);
});

test("两侧都没有滚动时验收失败", () => {
  assert.equal(
    compare(measured({ moved: false }), measured({ moved: false }), ["scroll"])
      .pass,
    false,
  );
});
test("两侧都漏测必验状态时报告状态名", () => {
  const report = compare(measured(), measured(), ["scroll", "hover"]);
  assert.equal(report.pass, false);
  assert.equal(
    report.checks.find((check) => check.name === "hover").pass,
    false,
  );
});
test("4 CSS px 的几何容差覆盖元素和整页", () => {
  assert.equal(compare(measured(), measured({ x: 4 }), ["scroll"]).pass, true);
  assert.equal(
    compare(measured(), measured({ x: 4.01 }), ["scroll"]).pass,
    false,
  );
  assert.equal(
    compare(measured(), measured({ height: 905 }), ["scroll"]).pass,
    false,
  );
});
test("页面异常使行为验证失败", () => {
  const local = measured();
  local.errors.push("脚本加载失败");
  assert.equal(compare(measured(), local, ["scroll"]).pass, false);
});
