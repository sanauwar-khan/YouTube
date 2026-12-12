import { useCallback, useEffect, useRef, useState } from "react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { Check, ShieldCheck } from "lucide-react";
import AuthDialog from "@/components/AuthDialog";
import { Button } from "@/components/ui/button";

declare global { interface Window { Razorpay?: any } }

const plans = [
  { name: "Free", features: ["Standard video access"] },
  { name: "Bronze", features: ["Premium video access"] },
  { name: "Silver", features: ["Premium video access"] },
  { name: "Gold", features: ["Premium video access"] },
];

export default function Subscriptions() {
  const { user, authInitialized } = useUser();
  const [current, setCurrent] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [planConfig, setPlanConfig] = useState<Record<string,{monthly:number;downloads:number}>>({});
  const [cycle, setCycle] = useState("monthly");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [signInOpen, setSignInOpen] = useState(false);
  const orderKey=useRef<{key:string;plan:string;cycle:string}|null>(null);

  const load = useCallback(async () => {
    if (!authInitialized || !user?._id) return;
    try {
      const plansResponse=await axiosInstance.get("/api/features/plans");
      setPlanConfig(plansResponse.data.plans||{});
      const response = await axiosInstance.get(`/api/features/subscription/${user._id}`);
      setCurrent(response.data.subscription);
      setHistory(response.data.history || []);
    } catch (error: any) {
      setMessage(error?.response?.data?.message || "Unable to load subscription details.");
    }
  }, [authInitialized, user?._id]);

  useEffect(() => {
    if (authInitialized && user?._id) void load();
  }, [authInitialized, load, user?._id]);

  const buy = async (plan: string) => {
    if (!authInitialized || !user?._id) {
      setMessage("Please sign in first.");
      setSignInOpen(true);
      return;
    }
    if (plan === "Free") return;
    if(!orderKey.current||orderKey.current.plan!==plan||orderKey.current.cycle!==cycle)
      orderKey.current={key:crypto.randomUUID(),plan,cycle};
    setLoading(true);setMessage("");
    try {
      const response = await axiosInstance.post("/api/features/subscription/order", {
        userId: user._id,
        plan,
        billingCycle: cycle,
      }, { headers: { "Idempotency-Key": orderKey.current.key } });
      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Unable to load Razorpay checkout."));
          document.body.appendChild(script);
        });
      }
      const checkout = new window.Razorpay({
        key: response.data.keyId,
        amount: response.data.order.amount,
        currency: response.data.order.currency,
        order_id: response.data.order.id,
        name: "YouTube",
        description: `${plan} membership`,
        prefill: { name: user.name, email: user.email },
        handler: async (payment: any) => {
          setLoading(true);
          try {
            await axiosInstance.post("/api/features/subscription/verify", { userId: user._id, ...payment });
            orderKey.current=null;
            setMessage("Payment verified and subscription activated.");
            await load();
          } catch (error: any) {
            setMessage(error?.response?.data?.message || "Payment verification failed; membership was not activated.");
          } finally { setLoading(false); }
        },
        modal: { ondismiss: () => setMessage("Checkout closed. No subscription was activated.") },
      });
      checkout.on("payment.failed", (failure: any) => setMessage(failure?.error?.description || "Payment failed. No subscription was activated."));
      checkout.open();
      setLoading(false);
    } catch (error: any) {
      setMessage(error?.response?.data?.message || error?.message || "Payment setup failed.");
      setLoading(false);
    }
  };

  const cancel = async () => {
    if (!user?._id || !window.confirm("Cancel renewal? Membership remains active until its paid-through date.")) return;
    try {
      await axiosInstance.post(`/api/features/subscription/cancel/${user._id}`);
      setMessage("Renewal cancelled. Current access remains until the expiry date.");
      await load();
    } catch (error: any) {
      setMessage(error?.response?.data?.message || "Unable to cancel subscription.");
    }
  };

  const multiplier = cycle === "quarterly" ? 3 : cycle === "yearly" ? 12 : 1;
  if (!authInitialized) {
    return (
      <main className="flex-1 p-4 sm:p-6 max-w-6xl mx-auto w-full">
        <p role="status" className="text-sm text-muted-foreground">
          Checking your sign-in status...
        </p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex-1 p-4 sm:p-6 max-w-6xl mx-auto w-full">
        <section className="mx-auto mt-10 max-w-md rounded-xl border bg-card p-6 text-center shadow-sm">
          <h1 className="text-2xl font-semibold">Sign in to view subscriptions</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in with Google to view membership plans and manage your subscription.
          </p>
          <Button className="mt-5 w-full" onClick={() => setSignInOpen(true)}>
            Continue with Google
          </Button>
        </section>
        <AuthDialog open={signInOpen} onOpenChange={setSignInOpen} />
      </main>
    );
  }

  return (
    <main className="flex-1 p-4 sm:p-6 max-w-6xl mx-auto w-full">
      <header className="mb-7">
        <p className="text-sm text-red-600 font-semibold">YOURTUBE MEMBERSHIP</p>
        <h1 className="text-3xl font-bold mt-1">Choose your plan</h1>
        <p className="text-gray-500 mt-2">Select a membership period and securely verify payments.</p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="text-sm">Current plan: <b>{current?.plan || "Free"}</b>
          {current?.expiresAt && <span className="text-gray-500"> · Valid until {new Date(current.expiresAt).toLocaleDateString()}</span>}
          {current?.cancelAtPeriodEnd && <span className="block text-amber-700">Renewal cancelled; access remains until expiry.</span>}
        </div>
        <select aria-label="Billing period" className="border rounded-lg px-3 py-2 bg-background" value={cycle} onChange={(event) => setCycle(event.target.value)}>
          <option value="monthly">Monthly</option><option value="quarterly">Quarterly (3 months)</option><option value="yearly">Yearly (12 months)</option>
        </select>
      </div>
      {message && <p role="status" className="mb-4 text-sm text-blue-700">{message}</p>}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {plans.map((plan, index) => {
          const sameActivePlan = current?.plan === plan.name && !current?.cancelAtPeriodEnd;
          const configuredPlan=planConfig[plan.name];
          return <article key={plan.name} className={`rounded-xl border p-5 flex flex-col bg-card ${index === 3 ? "border-red-500 shadow-md" : ""}`}>
            <div className="flex justify-between"><h2 className="text-xl font-semibold">{plan.name}</h2></div>
            <p className="mt-4"><b className="text-3xl">{configuredPlan?`₹${configuredPlan.monthly * multiplier}`:"—"}</b><span className="text-gray-500 text-sm"> / {cycle}</span></p>
            <p className="text-sm text-gray-500 mt-1">{configuredPlan?`${configuredPlan.downloads} downloads per day`:"Plan details unavailable"}</p>
            <ul className="space-y-3 my-6 flex-1">{plan.features.map((feature) => <li key={feature} className="text-sm flex gap-2"><Check size={17} className="text-green-600 shrink-0"/>{feature}</li>)}</ul>
            <button disabled={loading || !configuredPlan || sameActivePlan || plan.name === "Free"} onClick={() => void buy(plan.name)} className="w-full rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white py-2.5 font-medium">
              {sameActivePlan ? "Current plan" : plan.name === "Free" ? "Included" : current?.plan === plan.name ? "Renew " + plan.name : "Continue with " + plan.name}
            </button>
          </article>;
        })}
      </div>
      <div className="mt-6 text-xs text-gray-500 flex items-center gap-2"><ShieldCheck size={16}/> Payment is activated only after server-side Razorpay signature verification.</div>
      {current && !current.cancelAtPeriodEnd && <button className="mt-4 text-sm underline text-gray-500" onClick={() => void cancel()}>Cancel renewal</button>}
      {history.length > 0 && <section className="mt-8"><h2 className="font-semibold text-lg mb-3">Billing history</h2><div className="border rounded-xl divide-y">{history.map((item) => <div key={item._id} className="p-3 flex flex-wrap justify-between gap-2 text-sm"><span>{item.plan} · {item.billingCycle}</span><span>₹{item.amount} · {item.status}</span><span className="text-gray-500">{item.invoiceNumber || "Invoice pending"} · {new Date(item.createdAt).toLocaleDateString()}</span></div>)}</div></section>}
    </main>
  );
}
