// 在导航前安装计数器；只观察实际调用，不主动申请绘图上下文。
function observeRendering() {
  const canvases = new Map();
  let submits = 0;
  const record = (canvas, api) => {
    if (!canvases.has(canvas)) canvases.set(canvas, { api, calls: 0 });
    return canvases.get(canvas);
  };
  function wrap(proto, method, observe) {
    if (!proto || typeof proto[method] !== "function") return;
    const original = proto[method];
    proto[method] = function (...args) {
      const result = original.apply(this, args);
      observe(this, args, result);
      return result;
    };
  }
  wrap(HTMLCanvasElement.prototype, "getContext", (canvas, args, context) => {
    if (
      context &&
      ["webgpu", "webgl2", "webgl", "experimental-webgl"].includes(args[0])
    )
      record(canvas, args[0]);
  });
  for (const proto of [
    globalThis.WebGLRenderingContext?.prototype,
    globalThis.WebGL2RenderingContext?.prototype,
  ]) {
    for (const method of [
      "drawArrays",
      "drawElements",
      "drawArraysInstanced",
      "drawElementsInstanced",
    ])
      wrap(
        proto,
        method,
        (gl) =>
          record(
            gl.canvas,
            gl instanceof WebGL2RenderingContext ? "webgl2" : "webgl",
          ).calls++,
      );
  }
  wrap(globalThis.GPUQueue?.prototype, "submit", () => submits++);
  window.readRenderActivity = () => ({
    gpuSubmissions: submits,
    canvases: [...canvases]
      .filter(([c]) => c.isConnected)
      .map(([c, r]) => ({
        id: c.id,
        api: r.api,
        calls: r.calls,
        width: c.width,
        height: c.height,
      })),
  });
}
module.exports = { observeRendering };
