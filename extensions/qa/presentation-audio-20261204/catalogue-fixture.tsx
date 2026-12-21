import { useState } from "react"
import { createRoot } from "react-dom/client"
import i18n from "i18next"
import { CatalogueGameDemo } from "../../src/site/web/marketing/CatalogueGameDemo"
await i18n.changeLanguage("en")
function Fixture() {
  const [open, setOpen] = useState(true)

  return (
    <>
      <button data-testid="fixture-close" onClick={() => setOpen(false)}>
        Close fixture
      </button>
      {open && (
        <CatalogueGameDemo
          catalogueId={
            new URLSearchParams(location.search).get("game") ?? "family-mixup"
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error("Missing catalogue audio fixture root")
}

createRoot(rootElement).render(<Fixture />)
