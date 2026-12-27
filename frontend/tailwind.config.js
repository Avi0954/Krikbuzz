/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#090B0A",
        surface: "#121613",
        elevated: "#191F1A",
        accent: "#B9F65A",
        ink: "#F5F7F4",
        muted: "#89928A",
        line: "#252C26",
        danger: "#FF5C5C",
        warning: "#F5B841",
      },
      fontFamily: {
        display: ['"Space Grotesk"', "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
      },
      keyframes: {
        "live-pulse": {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.45", transform: "scale(0.88)" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "live-pulse": "live-pulse 1.8s ease-in-out infinite",
        "fade-up": "fade-up 220ms ease-out",
      },
    },
  },
  plugins: [],
};
