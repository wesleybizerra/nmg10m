// NMG10M - configuração do API
// Vazio = usa o mesmo endereço do servidor (site servido pelo próprio servidor)
// Para sites estáticos no Netlify, configure a URL do servidor como variável de ambiente
window.NMG_API = process.env.NMG_API_URL || 'https://offline-camp-diamond-produces.trycloudflare.com';