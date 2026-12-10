/* Configuration publique de l'espace client. Uniquement des valeurs publiques :
   l'URL du projet Supabase et la clé « anon » (jamais la clé service_role). Mêmes valeurs que l'application Pilot. */
window.PILOT_CLIENT = {
  supabaseUrl: "https://asuhargztdxwcoqhdxyt.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFzdWhhcmd6dGR4d2NvcWhkeHl0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEyMzIyNzcsImV4cCI6MjEwNjgwODI3N30.GZ_uNeVE70bpZRWHjsopD8-CHRXI1sPHrTejpjqASGo",
  appUrl: "",        // adresse de l'application Pilot (hébergeant p.html) pour les boutons « Consulter / signer / régler » des devis et factures
  loginUrl: ""       // adresse de la connexion Pilot (facultatif) : lien « Retour à la connexion »
};
