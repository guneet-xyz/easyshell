import { Footer } from "@/components/footer"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full w-full flex-col">
      {children}
      <Footer className="mt-auto" />
    </div>
  )
}
