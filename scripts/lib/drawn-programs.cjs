// 在导航前安装。只在采样窗口记录目标画布实际用于 draw 的程序，散列不依赖 GPU 句柄。
function observeDrawnPrograms() {
  const sources = new WeakMap(), current = new WeakMap();
  let sample;
  const digest = async value => {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  };
  for (const proto of [globalThis.WebGLRenderingContext?.prototype,
    globalThis.WebGL2RenderingContext?.prototype]) {
    if (!proto) continue;
    const link = proto.linkProgram, use = proto.useProgram;
    proto.linkProgram = function(program) {
      const result = link.call(this, program);
      // 链接后引擎可能分离或删除着色器，先按阶段保留内容签名。
      const stages = (this.getAttachedShaders(program) || []).map(shader => [
        this.getShaderParameter(shader, this.SHADER_TYPE), this.getShaderSource(shader)
      ]).sort((a, b) => a[0] - b[0]);
      if (stages.length) sources.set(program, digest(JSON.stringify(stages)));
      return result;
    };
    proto.useProgram = function(program) {
      const result = use.call(this, program);
      current.set(this, program);
      return result;
    };
    for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
      const draw = proto[name];
      if (!draw) continue;
      proto[name] = function(...args) {
        const result = draw.apply(this, args);
        if (sample && this.canvas === sample.canvas) {
          sample.draws++;
          const signature = sources.get(current.get(this));
          if (signature) sample.programs.add(signature);
          else sample.unidentified++;
        }
        return result;
      };
    }
  }
  window.sampleDrawnPrograms = async function(selector) {
    const canvas = document.querySelector(selector);
    if (!canvas) throw Error("缺少待测画布 " + selector);
    const windowData = {canvas, draws:0, unidentified:0, programs:new Set()};
    sample = windowData;
    try {
      for (let frame = 0; frame < 12; frame++)
        await new Promise(resolve => requestAnimationFrame(resolve));
    } finally { sample = undefined; }
    return {frames:12, draws:windowData.draws, unidentified:windowData.unidentified,
      hashes:[...new Set(await Promise.all(windowData.programs))].sort()};
  };
}
module.exports = {observeDrawnPrograms};
