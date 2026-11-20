/* 매장 <select>를 칩 버튼으로 바꿉니다. 휴대폰에서 #who를 설정 줄 옆에 두지 않고, nav 재렌더 후에도 칩을 다시 붙입니다. */
(function () {
  function enhance(nav) {
    if (!nav) return;
    nav.querySelectorAll("label.gloc").forEach(function (label) {
      var sel = label.querySelector("select");
      if (!sel) return;
      sel.classList.add("gloc-native");
      sel.setAttribute("tabindex", "-1");
      var chips = label.querySelector(".gloc-chips");
      if (!chips) {
        chips = document.createElement("div");
        chips.className = "gloc-chips";
        chips.setAttribute("role", "group");
        chips.setAttribute("aria-label", "매장 선택");
        label.appendChild(chips);
      }
      var html = "";
      for (var i = 0; i < sel.options.length; i++) {
        var opt = sel.options[i];
        html += '<button type="button" data-value="' + opt.value.replace(/"/g, "&quot;") + '"' +
          (opt.selected ? ' class="on"' : "") + ">" + opt.textContent + "</button>";
      }
      if (chips.dataset.sig !== html) {
        chips.innerHTML = html;
        chips.dataset.sig = html;
      } else {
        chips.querySelectorAll("button").forEach(function (b) {
          b.classList.toggle("on", b.getAttribute("data-value") === sel.value);
        });
      }
    });
  }

  function onClick(e) {
    var b = e.target.closest(".gloc-chips button");
    if (!b) return;
    var label = b.closest("label.gloc");
    var sel = label && label.querySelector("select");
    if (!sel) return;
    e.preventDefault();
    sel.value = b.getAttribute("data-value") || "";
    label.querySelectorAll(".gloc-chips button").forEach(function (x) {
      x.classList.toggle("on", x === b);
    });
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function boot() {
    var nav = document.getElementById("nav");
    if (!nav) return;
    enhance(nav);
    nav.addEventListener("click", onClick);
    new MutationObserver(function () { enhance(nav); }).observe(nav, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
