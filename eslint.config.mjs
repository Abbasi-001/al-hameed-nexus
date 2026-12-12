import next from "eslint-config-next";

const config = [
  ...next,
  // The logo is a private, authenticated image; next/image optimisation does not apply.
  { rules: { "@next/next/no-img-element": "off" } },
  { ignores: [".next/**", "node_modules/**", "src/generated/**", "next-env.d.ts"] },
];
export default config;
