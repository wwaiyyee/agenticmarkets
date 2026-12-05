module.exports = {
  "src/**/*.{ts,tsx}": ["eslint --fix --max-warnings=0", () => "npm run typecheck"],
};
