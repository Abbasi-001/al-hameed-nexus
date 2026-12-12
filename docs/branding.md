# Branding

The company and the app are spelled **Al-Hameed** (A-L-H-A-M-E-E-D). The app display name is **Al-Hameed Nexus**.

## Logo
The official logo files come from the company (originals are kept byte-for-byte in `public/brand/`):
- `logo.png` (512x140) - full colour logo for light backgrounds (app header, sign-in/setup screens, documents).
- `logo-white.png` (512x140) - white-text version of the same logo for dark backgrounds (not used on the current light screens).
- `mark.png` (512x512) - the symbol only.
`public/icons/` holds favicon/PWA/Apple-touch variants generated from `mark.png` by proportional scaling only (centred on white; no cropping or distortion). The logo is never redrawn or traced. An administrator may still upload a company logo (Onboarding); it then replaces the bundled one in the sidebar.

## Not renamed (technical identifiers)
Database names (`alhamid_nexus`), default data folders (`D:\AlHamidNexusData`), the npm package name, migration folder names and historical entries in `docs/QA_REPORT.md` keep the old spelling to avoid breaking existing installs and backups.