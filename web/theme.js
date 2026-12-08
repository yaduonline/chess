/* Apply the saved theme before first paint so a dark-theme visitor never sees a white flash. "system" stores nothing and lets the CSS media query decide. Kept as an external file so the CSP can forbid inline scripts. */
(function(){try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t);}catch(e){}})();
