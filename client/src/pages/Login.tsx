import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ShieldCheck, Lock, Mail, AlertCircle, ArrowRight, Eye, EyeOff, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { authApi } from '@/api/services'
import { useAuthStore } from '@/store/authStore'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'

const loginSchema = z.object({
  email: z.string().min(2, 'Please enter a valid email address or User ID'),
  password: z.string().min(3, 'Password is required'),
})

type LoginFormValues = z.infer<typeof loginSchema>

export function Login() {
  const navigate = useNavigate()
  const { setAuth } = useAuthStore()
  const { settings: siteSettings, loadSettings } = useSiteSettingsStore()
  const [serverError, setServerError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: 'masteradmin',
      password: '24UDVk8tu$',
    },
  })

  const fillTempAdmin = () => {
    setValue('email', 'masteradmin', { shouldValidate: true })
    setValue('password', '24UDVk8tu$', { shouldValidate: true })
    setServerError(null)
  }

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null)
    setLoading(true)
    try {
      const data = await authApi.login(values)
      setAuth(data.user, data.token)
      if (
        data.user.role === 'admin' ||
        data.user.role_type === 'Admin' ||
        data.user.role_type === 'Executive' ||
        data.user.level === 'L3'
      ) {
        navigate('/users')
      } else if (['Sales', 'Finance', 'Project'].includes(data.user.role_type)) {
        navigate('/sales/leads')
      } else {
        navigate('/dashboard')
      }
    } catch (err: any) {
      setServerError(err.message || 'Authentication failed. Please check credentials.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col justify-center items-center p-4 select-none">
      <div className="w-full max-w-sm">
        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-zinc-900 border border-zinc-800 text-white mb-2 shadow-xs">
            <ShieldCheck className="w-5 h-5 text-zinc-100" />
          </div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            {siteSettings.site_title || 'AVO ERP'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">{siteSettings.site_tagline || 'Enterprise Core'}</p>
        </div>

        <Card className="border-zinc-800 bg-white text-zinc-950 shadow-xl">
          <CardHeader className="pb-3 border-b border-zinc-100">
            <CardTitle className="text-sm font-semibold text-zinc-900">Sign In</CardTitle>
            <CardDescription className="text-xs text-zinc-500">
              Enter your enterprise credentials to access the system
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-3">
            {serverError && (
              <div className="mb-3 p-2 bg-zinc-50 border border-rose-200 rounded text-xs text-rose-700 flex items-center">
                <AlertCircle className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="email" className="text-xs font-medium text-zinc-700">Email Address or User ID</Label>
                <div className="relative">
                  <Mail className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                  <Input
                    id="email"
                    type="text"
                    autoComplete="username"
                    placeholder="masteradmin or vijay3208"
                    className="pl-8 text-xs h-8 bg-zinc-50/50 border-zinc-200"
                    error={errors.email?.message}
                    {...register('email')}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="password" className="text-xs font-medium text-zinc-700">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    className="pl-8 pr-8 text-xs h-8 bg-zinc-50/50 border-zinc-200"
                    error={errors.password?.message}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2 text-zinc-400 hover:text-zinc-700 cursor-pointer p-0.5"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                className="w-full h-8 text-xs bg-zinc-900 hover:bg-black text-white font-medium mt-1"
                isLoading={loading}
              >
                Sign In
                <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
              </Button>
            </form>

            {/* Temporary Dev Admin Credentials Box */}
            <div className="mt-4 pt-3 border-t border-zinc-100">
              <div className="p-2.5 rounded-md bg-amber-50/70 border border-amber-200/80 text-[11px] text-zinc-700">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-semibold text-amber-900 inline-flex items-center gap-1 uppercase tracking-wider text-[10px]">
                    <KeyRound className="w-3 h-3 text-amber-700" />
                    Temporary Admin Access
                  </span>
                  <button
                    type="button"
                    onClick={fillTempAdmin}
                    className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 cursor-pointer transition-colors"
                  >
                    Use Credentials
                  </button>
                </div>
                <div className="grid grid-cols-[64px_1fr] gap-y-0.5 font-mono text-[11px]">
                  <span className="text-zinc-500 font-sans">User ID:</span>
                  <span className="font-semibold text-zinc-900 select-all">masteradmin</span>
                  <span className="text-zinc-500 font-sans">Password:</span>
                  <span className="font-semibold text-zinc-900 select-all">24UDVk8tu$</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
