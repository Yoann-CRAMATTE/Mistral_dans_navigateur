// Page d'autorisation du micro : le panneau latéral ne peut pas afficher la demande,
// on la pose ici, dans un onglet normal de l'extension. Une fois accordée, le panneau fonctionne.
const result = document.getElementById('result');

document.getElementById('allowBtn').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    result.textContent = 'Micro autorisé. Vous pouvez fermer cet onglet et utiliser la dictée.';
  } catch (err) {
    result.textContent = 'Micro refusé ou indisponible (' + err.name + '). Autorisez-le dans les réglages du site, puis réessayez.';
  }
});
