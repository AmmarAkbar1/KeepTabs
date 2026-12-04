import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router";
import { supabase } from "@/lib/supabase";
import { fileToAvatarBlob, uploadUserAvatar, removeUserAvatar } from "@/lib/avatar";
import { unregisterAndroidDeviceToken } from "@/lib/push-bridge";
import appLogo from "@/assets/app-icon.png";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  ChevronLeft,
  LogOut,
  Trash2,
  MoreVertical,
  Camera,
  Upload,
  Loader2,
} from "lucide-react";

export const AVATAR_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#059669",
  "#d97706",
  "#0891b2",
  "#4f46e5",
];

export function getAvatarColor(name: string): string {
  if (!name) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function getInitials(name: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

interface AppHeaderProps {
  username?: string;
  backTo?: string;
  title?: string;
  avatarUrl?: string;
  onAvatarChange?: (url: string) => void;
}

export function AppHeader({
  username = "User",
  backTo,
  title,
  avatarUrl,
  onAvatarChange,
}: AppHeaderProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [currentAvatarUrl, setCurrentAvatarUrl] = useState<string>(avatarUrl || "");
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [pendingBlob, setPendingBlob] = useState<Blob | null>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [userId, setUserId] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewObjectUrlRef = useRef<string | null>(null);
  const navigate = useNavigate();

  const revokePreviewObjectUrl = () => {
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      revokePreviewObjectUrl();
    };
  }, []);

  useEffect(() => {
    if (avatarUrl !== undefined) {
      setCurrentAvatarUrl(avatarUrl);
    }
  }, [avatarUrl]);

  useEffect(() => {
    async function loadUserSession() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user) {
        setUserId(session.user.id);
        const { data: profile } = await supabase
          .from("profiles")
          .select("avatar_url")
          .eq("id", session.user.id)
          .maybeSingle();

        const url = profile?.avatar_url || session.user.user_metadata?.avatar_url || "";
        setCurrentAvatarUrl((prev) => prev || url);
      }
    }
    loadUserSession();
  }, []);

  const handleOpenAvatarDialog = () => {
    revokePreviewObjectUrl();
    setPendingBlob(null);
    setPreviewUrl(currentAvatarUrl);
    setAvatarOpen(true);
  };

  const handleAvatarDialogOpenChange = (open: boolean) => {
    if (!open) {
      revokePreviewObjectUrl();
      setPendingBlob(null);
      setPreviewUrl(currentAvatarUrl);
    }
    setAvatarOpen(open);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const blob = await fileToAvatarBlob(file);
      revokePreviewObjectUrl();
      const objectUrl = URL.createObjectURL(blob);
      previewObjectUrlRef.current = objectUrl;
      setPendingBlob(blob);
      setPreviewUrl(objectUrl);
    } catch (err: any) {
      toast.error(err.message || "Failed to process image");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemovePhoto = () => {
    revokePreviewObjectUrl();
    setPendingBlob(null);
    setPreviewUrl("");
  };

  const handleSaveAvatar = async () => {
    if (!userId) return;
    setSavingAvatar(true);
    try {
      if (pendingBlob) {
        const publicUrl = await uploadUserAvatar(pendingBlob, userId);
        revokePreviewObjectUrl();
        setPendingBlob(null);
        setCurrentAvatarUrl(publicUrl);
        setPreviewUrl(publicUrl);
        onAvatarChange?.(publicUrl);
        setAvatarOpen(false);
        toast.success("Profile picture updated!");
      } else if (!previewUrl && currentAvatarUrl) {
        await removeUserAvatar(userId);
        setCurrentAvatarUrl("");
        onAvatarChange?.("");
        setAvatarOpen(false);
        toast.success("Profile picture removed!");
      }
    } catch (err: any) {
      toast.error("Failed to update profile picture: " + (err.message || "Unknown error"));
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleSignOut = async () => {
    await unregisterAndroidDeviceToken();
    await supabase.auth.signOut();
    toast.success("Signed out successfully");
    navigate("/login");
  };

  const handleDeleteAccount = async () => {
    const { error } = await supabase.rpc("delete_user");
    if (error) {
      toast.error("Failed to delete account: " + error.message);
    } else {
      await unregisterAndroidDeviceToken();
      await supabase.auth.signOut();
      toast.success("Your account has been deleted.");
      navigate("/login");
    }
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border/80 bg-card/80 backdrop-blur-md px-4 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            {backTo && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => navigate(backTo)}
                className="h-9 w-9 text-muted-foreground hover:text-foreground"
                aria-label="Back"
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
            )}

            <Link to="/" className="flex items-center gap-2 group">
              <img
                src={appLogo}
                alt="KeepTabs"
                className="h-8 w-8 transition-transform group-hover:scale-105 drop-shadow-sm"
              />
              <span className="font-bold text-lg tracking-tight text-foreground hidden sm:inline">
                KeepTabs
              </span>
            </Link>

            {title && (
              <div className="flex items-center gap-2 pl-2 border-l border-border text-foreground font-semibold">
                <span>{title}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="flex items-center gap-2 px-2 py-1.5 h-auto rounded-full hover:bg-accent focus-visible:ring-1"
                >
                  <Avatar className="h-8 w-8">
                    {currentAvatarUrl && (
                      <AvatarImage src={currentAvatarUrl} alt={username} />
                    )}
                    <AvatarFallback
                      style={{ backgroundColor: getAvatarColor(username) }}
                    >
                      {getInitials(username)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="font-medium text-sm hidden sm:inline max-w-[120px] truncate">
                    {username}
                  </span>
                  <MoreVertical className="h-4 w-4 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2">
                  <p className="text-sm font-semibold text-foreground truncate">{username}</p>
                  <p className="text-xs text-muted-foreground">KeepTabs Member</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleOpenAvatarDialog} className="gap-2">
                  <Camera className="h-4 w-4 text-muted-foreground" />
                  <span>Change Profile Picture</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleSignOut} className="gap-2">
                  <LogOut className="h-4 w-4 text-muted-foreground" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setDeleteOpen(true)}
                  className="gap-2 text-destructive focus:bg-destructive/15 focus:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete Account</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Change Profile Picture Dialog */}
      <AlertDialog open={avatarOpen} onOpenChange={handleAvatarDialogOpenChange}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Change Profile Picture</AlertDialogTitle>
            <AlertDialogDescription>
              Upload a photo to customize your avatar across KeepTabs.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="flex flex-col items-center justify-center gap-4 py-4">
            <div className="relative">
              <Avatar className="h-24 w-24 ring-2 ring-border shadow-lg">
                {previewUrl && <AvatarImage src={previewUrl} alt={username} />}
                <AvatarFallback
                  className="text-2xl"
                  style={{ backgroundColor: getAvatarColor(username) }}
                >
                  {getInitials(username)}
                </AvatarFallback>
              </Avatar>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="gap-1.5"
                disabled={savingAvatar}
              >
                <Upload className="h-3.5 w-3.5" />
                {previewUrl ? "Choose Another Photo" : "Upload Photo"}
              </Button>

              {previewUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRemovePhoto}
                  className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={savingAvatar}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Photo
                </Button>
              )}
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={savingAvatar}
              onClick={() => handleAvatarDialogOpenChange(false)}
            >
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              onClick={handleSaveAvatar}
              disabled={savingAvatar || (!pendingBlob && previewUrl === currentAvatarUrl)}
              className="font-semibold"
            >
              {savingAvatar && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Changes
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Account Confirmation Dialog */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete your account
              and remove all associated data from KeepTabs.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteAccount}>
              Delete Account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
