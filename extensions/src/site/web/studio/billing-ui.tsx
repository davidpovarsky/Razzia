import type { BillingUi } from "@razzia/extensions/editor"
import { Button, Card, Select } from "@razzia/extensions/platform-ui"

export const siteBillingUi: BillingUi = {
  Button: (props) => <Button {...props} variant="primary" />,
  Card: ({ children }) => <Card className="site-account-card">{children}</Card>,
  Select: ({ label, value, onChange, options }) => (
    <Select
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  ),
}
