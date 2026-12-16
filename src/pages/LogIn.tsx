import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { toast } from "sonner";
import appLogo from "@/assets/app-icon.png";
import { Loader2, ArrowLeft, MailCheck } from "lucide-react";

export default function LogIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [codeVerified, setCodeVerified] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  const navigate = useNavigate();

  const handleLogIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setErrorMsg(error.message);
      toast.error("Login failed: " + error.message);
      setLoading(false);
    } else {
      toast.success("Welcome back!");
      navigate("/", { replace: true });
    }
  };

  const handleSendResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg("Please enter your email address");
      toast.error("Please enter your email address");
      return;
    }

    setLoading(true);

    const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail);

    setLoading(false);

    if (error) {
      setErrorMsg(error.message);
      toast.error("Failed to send reset code: " + error.message);
    } else {
      setCodeSent(true);
      toast.success("Reset code sent! Check your email.");
    }
  };

  const handleVerifyAndResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    const trimmedEmail = email.trim();
    const trimmedCode = resetCode.trim();

    if (!codeVerified && !trimmedCode) {
      setErrorMsg("Please enter the code from your email");
      toast.error("Please enter the code from your email");
      return;
    }

    if (newPassword.length < 6) {
      setErrorMsg("Password must be at least 6 characters");
      toast.error("Password must be at least 6 characters");
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setErrorMsg("Passwords do not match");
      toast.error("Passwords do not match");
      return;
    }

    setLoading(true);

    if (!codeVerified) {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: trimmedEmail,
        token: trimmedCode,
        type: "recovery",
      });

      if (verifyError) {
        setLoading(false);
        setErrorMsg(verifyError.message);
        toast.error("Invalid or expired code: " + verifyError.message);
        return;
      }

      setCodeVerified(true);
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    setLoading(false);

    if (updateError) {
      setErrorMsg(updateError.message);
      toast.error("Failed to update password: " + updateError.message);
    } else {
      toast.success("Password updated successfully!");
      navigate("/", { replace: true });
    }
  };

  const handleResendCode = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || loading) return;

    setErrorMsg("");
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail);
    setLoading(false);

    if (error) {
      setErrorMsg(error.message);
      toast.error("Failed to resend code: " + error.message);
    } else {
      setCodeVerified(false);
      setResetCode("");
      toast.success("New reset code sent! Check your email.");
    }
  };

  const openForgotMode = () => {
    setErrorMsg("");
    setCodeSent(false);
    setCodeVerified(false);
    setResetCode("");
    setNewPassword("");
    setConfirmNewPassword("");
    setForgotMode(true);
  };

  const backToLogin = () => {
    setErrorMsg("");
    setCodeSent(false);
    setCodeVerified(false);
    setResetCode("");
    setNewPassword("");
    setConfirmNewPassword("");
    setForgotMode(false);
  };

  if (forgotMode) {
    return (
      <main className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-border bg-card/80 backdrop-blur shadow-xl">
          <CardHeader className="text-center space-y-2">
            <div className="flex justify-center mb-2">
              <img src={appLogo} alt="KeepTabs" className="h-16 w-16 drop-shadow-md" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-primary">
              Reset Password
            </CardTitle>
            <CardDescription>
              {codeSent
                ? `Enter the reset code sent to ${email.trim()} and choose a new password`
                : "Enter your account email and we'll send you a reset code"}
            </CardDescription>
          </CardHeader>

          {codeSent ? (
            <form onSubmit={handleVerifyAndResetPassword}>
              <CardContent className="space-y-4">
                {errorMsg && (
                  <div className="rounded-lg bg-destructive/15 border border-destructive/20 p-3 text-sm text-destructive font-medium">
                    {errorMsg}
                  </div>
                )}

                <div className="rounded-lg bg-primary/10 border border-primary/20 p-3 text-xs text-muted-foreground flex items-start gap-2.5">
                  <MailCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  {codeVerified ? (
                    <p className="text-foreground font-medium">
                      Reset code verified! Enter a new password below to finish.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <p>
                        Check your inbox for a reset code sent to{" "}
                        <span className="font-medium text-foreground">{email.trim()}</span>.
                      </p>
                      <p>
                        Don&apos;t see it? Check your spam or junk folder.
                      </p>
                    </div>
                  )}
                </div>

                {!codeVerified && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Reset Code
                      </label>
                      <button
                        type="button"
                        onClick={handleResendCode}
                        disabled={loading}
                        className="text-xs text-primary hover:underline font-medium disabled:opacity-50"
                      >
                        Resend code
                      </button>
                    </div>
                    <Input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="Enter reset code"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      required
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    New Password
                  </label>
                  <PasswordInput
                    placeholder="••••••••"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Confirm New Password
                  </label>
                  <PasswordInput
                    placeholder="••••••••"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                  />
                </div>
              </CardContent>

              <CardFooter className="flex flex-col space-y-3">
                <Button type="submit" className="w-full font-semibold" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {loading ? "Updating Password..." : "Reset Password"}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="w-full text-muted-foreground"
                  onClick={backToLogin}
                  disabled={loading}
                >
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Back to Log In
                </Button>
              </CardFooter>
            </form>
          ) : (
            <form onSubmit={handleSendResetCode}>
              <CardContent className="space-y-4">
                {errorMsg && (
                  <div className="rounded-lg bg-destructive/15 border border-destructive/20 p-3 text-sm text-destructive font-medium">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Email
                  </label>
                  <Input
                    type="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </CardContent>

              <CardFooter className="flex flex-col space-y-3">
                <Button type="submit" className="w-full font-semibold" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {loading ? "Sending..." : "Send Reset Code"}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="w-full text-muted-foreground"
                  onClick={backToLogin}
                  disabled={loading}
                >
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Back to Log In
                </Button>
              </CardFooter>
            </form>
          )}
        </Card>
      </main>
    );
  }

  return (
    <main className="flex-1 flex items-center justify-center p-4">
      <Card className="w-full max-w-md border-border bg-card/80 backdrop-blur shadow-xl">
        <CardHeader className="text-center space-y-2">
          <div className="flex justify-center mb-2">
            <img src={appLogo} alt="KeepTabs" className="h-16 w-16 drop-shadow-md" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight text-primary">
            Welcome to KeepTabs
          </CardTitle>
          <CardDescription>
            Enter your email and password to access your tabs
          </CardDescription>
        </CardHeader>

        <form onSubmit={handleLogIn}>
          <CardContent className="space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-destructive/15 border border-destructive/20 p-3 text-sm text-destructive font-medium">
                {errorMsg}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Email
              </label>
              <Input
                type="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Password
                </label>
                <button
                  type="button"
                  onClick={openForgotMode}
                  className="text-xs text-primary hover:underline font-medium"
                >
                  Forgot password?
                </button>
              </div>
              <PasswordInput
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </CardContent>

          <CardFooter className="flex flex-col space-y-4">
            <Button type="submit" className="w-full font-semibold" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {loading ? "Logging in..." : "Log In"}
            </Button>

            <p className="text-sm text-center text-muted-foreground">
              Don't have an account?{" "}
              <Link to="/register" className="text-primary hover:underline font-medium">
                Register here
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
