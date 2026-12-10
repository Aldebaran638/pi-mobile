// Built-in trusted script URLs are also included (when available) in offline caching.
export const bundledThemes=["emerald","amber","violet","tno-1962","tno-neural-1962","comic-atelier"].map(name=>
  `/themes/${name}.js${name==="tno-neural-1962"?"?v=3":""}`);
