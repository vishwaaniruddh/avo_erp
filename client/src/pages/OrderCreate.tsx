import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { M4OrderWizardTab } from '@/components/sales-m4/M4OrderWizardTab'

export function OrderCreate() {
  const navigate = useNavigate()

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="outline" size="icon" aria-label="Back to Sales Orders" onClick={() => navigate('/orders')}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Create Sales Order — Module 10 Gate 1 Wizard
          </h1>
          <p className="text-sm text-slate-500">
            Supply classification, Buyer GSTIN vault, Customer PO verification, Credit screening &amp; Tally sync
          </p>
        </div>
      </div>

      <M4OrderWizardTab
        onCreated={(created) => {
          navigate(created.status === 'on_hold' ? '/orders?status=on_hold' : '/orders')
        }}
      />
    </div>
  )
}
