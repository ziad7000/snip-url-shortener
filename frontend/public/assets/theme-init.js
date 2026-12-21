try {
  var savedTheme = window.localStorage.getItem("snip_theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    document.documentElement.dataset.theme = savedTheme;
  }
} catch {
  // Ignore storage access errors in restricted contexts.
}
