import BuddyChat from "@/components/BuddyChat";
import { ACCUEIL_BUDDY, type RoleBuddy } from "@/lib/buddy";

/** Buddy, présent sur toutes les pages : son message d'accueil dépend du profil */
export default function Buddy({ role }: { role: RoleBuddy }) {
  const a = ACCUEIL_BUDDY[role];
  return <BuddyChat accueil={a.message} suggestions={a.suggestions} profil={role} />;
}
