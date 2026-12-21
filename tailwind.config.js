/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        pixel: ['"Press Start 2P"', "monospace"],
      },
      colors: {
        nes: {
          felt: "#185a37",
          feltDark: "#103f26",
          ink: "#0f0f0f",
          card: "#fcfcfc",
          gold: "#f8b800",
          goldDark: "#c88000",
          red: "#d82800",
          redDark: "#a01800",
          cobalt: "#0058f8",
          cobaltDark: "#0038a8",
          green: "#00a800",
          gray: "#7c7c7c",
          lightGray: "#bcbcbc",
        },
      },
      boxShadow: {
        pixel: "4px 4px 0px #0f0f0f",
        "pixel-sm": "2px 2px 0px #0f0f0f",
        "pixel-inset": "inset -3px -3px 0px rgba(0,0,0,0.35), inset 3px 3px 0px rgba(255,255,255,0.25)",
      },
    },
  },
  plugins: [],
};
