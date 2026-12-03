// 各组件只接收页面内容；交互状态集中在浏览器端 controller.js。
function escape(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
function icon(id, classes) {
  return (
    '<svg class="' +
    classes +
    '" aria-hidden="true"><use href="#' +
    escape(id) +
    '"></use></svg>'
  );
}
function themePicker(icons) {
  const symbols = icons
    .map(
      (i) =>
        '<symbol id="' +
        escape(i.id) +
        '" viewBox="' +
        escape(i.box) +
        '">' +
        i.paths.map((d) => '<path d="' + escape(d) + '"/>').join("") +
        "</symbol>",
    )
    .join("");
  const choices = [
    ["light", "sun-fill"],
    ["dark", "moon-stars-fill"],
    ["auto", "circle-half"],
  ];
  const buttons = choices
    .map(
      ([name, id]) =>
        `<li><button class="dropdown-item d-flex align-items-center" data-bs-theme-value="${name}" aria-pressed="false">${icon(id, "bi me-2 opacity-50")}${name[0].toUpperCase() + name.slice(1)}${icon("check2", "bi ms-auto d-none")}</button></li>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${symbols}</svg>
  <div class="dropdown position-fixed bottom-0 end-0 mb-3 me-3 bd-mode-toggle">
  <button class="btn btn-bd-primary py-2 dropdown-toggle d-flex align-items-center" id="bd-theme" aria-expanded="false" aria-label="Toggle theme (auto)">${icon("circle-half", "bi my-1 theme-icon-active")}<span class="visually-hidden" id="bd-theme-text">Toggle theme</span></button>
  <ul class="dropdown-menu dropdown-menu-end shadow" aria-labelledby="bd-theme-text">${buttons}</ul></div>`;
}
function header() {
  return `<header data-bs-theme="dark"><nav class="navbar navbar-expand-md fixed-top bg-dark"><div class="container-fluid">
  <a class="navbar-brand" href="#">Carousel</a><button class="navbar-toggler" aria-controls="navbarCollapse" aria-expanded="false" aria-label="Toggle navigation"><span class="navbar-toggler-icon"></span></button>
  <div class="collapse navbar-collapse" id="navbarCollapse"><ul class="navbar-nav me-auto mb-2 mb-md-0"><li class="nav-item"><a class="nav-link active" aria-current="page" href="#">Home</a></li><li class="nav-item"><a class="nav-link" href="#">Link</a></li><li class="nav-item"><a class="nav-link disabled" aria-disabled="true">Disabled</a></li></ul><form class="d-flex" role="search"><input class="form-control me-2" type="search" placeholder="Search" aria-label="Search"><button class="btn btn-outline-success" type="submit">Search</button></form></div></div></nav></header>`;
}
function placeholder(size, classes) {
  const feature = size === 500;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="bd-placeholder-img ${classes}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" ${size === "100%" ? 'aria-hidden="true"' : 'role="img" aria-label="Placeholder"'}><rect width="100%" height="100%" fill="var(--bs-secondary-${feature ? "bg" : "color"})"/>${feature ? '<text x="50%" y="50%" fill="var(--bs-secondary-color)" dy=".3em">500x500</text>' : ""}</svg>`;
}
function carousel(slides) {
  const indicators = slides
    .map(
      (_, i) =>
        `<button type="button" data-bs-target="#myCarousel" data-bs-slide-to="${i}" class="${i === 0 ? "active" : ""}" ${i === 0 ? 'aria-current="true"' : ""} aria-label="Slide ${i + 1}"></button>`,
    )
    .join("");
  const items = slides
    .map(
      (s, i) =>
        `<div class="carousel-item${i === 0 ? " active" : ""}">${placeholder("100%", "")}<div class="container"><div class="carousel-caption ${["text-start", "", "text-end"][i] || ""}"><h1>${escape(s.title)}</h1><p class="${i === 0 ? "opacity-75" : ""}">${escape(s.text)}</p><p><a class="btn btn-lg btn-primary" href="#">${escape(s.action)}</a></p></div></div></div>`,
    )
    .join("");
  const arrows = [
    ["prev", "Previous"],
    ["next", "Next"],
  ]
    .map(
      ([dir, name]) =>
        `<button class="carousel-control-${dir}" data-bs-slide="${dir}"><span class="carousel-control-${dir}-icon" aria-hidden="true"></span><span class="visually-hidden">${name}</span></button>`,
    )
    .join("");
  return `<div id="myCarousel" class="carousel slide mb-6 pointer-event"><div class="carousel-indicators">${indicators}</div><div class="carousel-inner">${items}</div>${arrows}</div>`;
}
function card(c) {
  return `<div class="col-lg-4">${placeholder(140, "rounded-circle")} <h2 class="fw-normal">${escape(c.title)}</h2><p>${escape(c.text)}</p><p><a class="btn btn-secondary" href="#">${escape(c.action)}</a></p></div>`;
}
function feature(f, i) {
  return `<hr class="featurette-divider"><div class="row featurette"><div class="col-md-7 ${i % 2 ? "order-md-2" : ""}"><h2 class="featurette-heading fw-normal lh-1">${escape(f.title)} <span class="text-body-secondary">${escape(f.accent)}</span></h2><p class="lead">${escape(f.text)}</p></div><div class="col-md-5 ${i % 2 ? "order-md-1" : ""}">${placeholder(500, "bd-placeholder-img-lg featurette-image img-fluid mx-auto")}</div></div>`;
}
function render(d) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(d.title)}</title><link rel="stylesheet" href="bootstrap.css"><link rel="stylesheet" href="carousel.css"><link rel="stylesheet" href="example.css"><script defer src="controller.js"></script></head><body>${themePicker(d.icons)}${header()}<main>${carousel(d.slides)}<div class="container marketing"><div class="row">${d.cards.map(card).join("")}</div>${d.features.map(feature).join("")}<hr class="featurette-divider"></div><footer class="container"><p class="float-end"><a href="#">Back to top</a></p><p>${escape(d.copyright)} <a href="#">Privacy</a> · <a href="#">Terms</a></p></footer></main></body></html>`;
}
module.exports = { render };
