# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: manager.spec.ts >> switches the language and keeps it after a reload
- Location: tests/manager.spec.ts:37:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('button', { name: 'Valider' })
Expected: visible
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('button', { name: 'Valider' }) with timeout 20000ms
  - waiting for getByRole('button', { name: 'Valider' })

```

```yaml
- banner:
  - link "Home":
    - /url: /
    - img "Tadazz"
  - link "Back to website":
    - /url: /
  - combobox "Changer de langue": FR
- main:
  - heading "Join a game" [level=1]
  - paragraph: Code PIN
  - textbox "Chiffre 1 du code PIN"
  - textbox "Chiffre 2 du code PIN"
  - textbox "Chiffre 3 du code PIN"
  - textbox "Chiffre 4 du code PIN"
  - textbox "Chiffre 5 du code PIN"
  - textbox "Chiffre 6 du code PIN"
  - button "Join game"
```

# Test source

```ts
  1  | import { expect, test } from "@razzia/e2e/utils/fixtures"
  2  | import { t } from "@razzia/e2e/utils/i18n"
  3  | import { loginManagerWithPassword } from "@razzia/e2e/utils/manager"
  4  | 
  5  | test("refuses a wrong manager password", async ({ page }) => {
  6  |   await page.goto("/manager")
  7  |   await page.getByPlaceholder(t("manager:passwordPlaceholder")).fill("wrong")
  8  |   await page.getByRole("button", { name: t("common:submit") }).click()
  9  | 
  10 |   await expect(
  11 |     page.getByText(t("errors:manager.invalidPassword")),
  12 |   ).toBeVisible()
  13 |   await expect(page).toHaveURL(/\/manager$/u)
  14 | })
  15 | 
  16 | test("keeps the manager logged in after a reload", async ({ page }) => {
  17 |   await loginManagerWithPassword(page)
  18 |   await page.reload()
  19 | 
  20 |   await expect(page.getByText(t("manager:configurationsTitle"))).toBeVisible()
  21 | })
  22 | 
  23 | test("logs the manager out", async ({ page }) => {
  24 |   await loginManagerWithPassword(page)
  25 |   await page.getByRole("button", { name: t("manager:logout") }).click()
  26 | 
  27 |   await expect(page).toHaveURL(/\/manager$/u)
  28 |   await expect(
  29 |     page.getByPlaceholder(t("manager:passwordPlaceholder")),
  30 |   ).toBeVisible()
  31 | 
  32 |   await page.goto("/manager/config")
  33 | 
  34 |   await expect(page).toHaveURL(/\/manager$/u)
  35 | })
  36 | 
  37 | test("switches the language and keeps it after a reload", async ({ page }) => {
  38 |   await page.goto("/game")
  39 |   await page.getByRole("combobox", { name: t("common:changeLanguage") }).click()
  40 |   await page.getByRole("option", { name: t("common:language.fr") }).click()
  41 | 
  42 |   await expect(page.getByText(t("game:pinLabel", { lng: "fr" }))).toBeVisible()
  43 |   await expect(
  44 |     page.getByRole("button", { name: t("common:submit", { lng: "fr" }) }),
> 45 |   ).toBeVisible()
     |     ^ Error: expect(locator).toBeVisible() failed
  46 | 
  47 |   await page.reload()
  48 | 
  49 |   await expect(page.getByText(t("game:pinLabel", { lng: "fr" }))).toBeVisible()
  50 | })
  51 | 
```