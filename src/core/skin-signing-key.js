// Zick Launcher - chave de assinatura das texturas do servidor Yggdrasil local.
//
// Precisa ser a MESMA em todas as instâncias do launcher. O authlib-injector de
// cada cliente só aceita a propriedade "textures" se ela estiver assinada pela
// chave publicada no metadata do Yggdrasil daquele próprio cliente. Com uma
// chave gerada a cada execução, quem entra no mundo de outro jogador recebia
// "Property textures has been tampered with (signature invalid)" e via todo
// mundo com a skin padrão, enquanto o anfitrião enxergava todos corretamente
// (ele assinava e verificava com a mesma chave local).
//
// Trocar esta chave invalida a verificação em versões antigas do launcher:
// publique a troca junto com a versão nova e exija que os dois lados atualizem.
const SIGNING_KEYS = {
  publicKey: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu7VhBnbl8PNF4LkH4ZY2
KwG1g+DLzHOXsbNhkpfZf/KkgeeeorVOeYrPUPWsDP+4Y5tlT+ciTUXifMRHS/bY
SKgw8dQvu6fI+j1ijZh1KvQ6wmhcBdF7veZxF6e1zFu3rPD1Gw9EGWjpNOVqfkFm
knh9Y4UAZeiapsvQHcKDjvMePj59x6nFmRf7OPRPTWjVgFBYawCaRHh2DB5L21qQ
AxjX5E4gSg28es+n6HTAPs4QKFRKlMfDYKmYd1TYFwVjRGxmA2uplB44HosyOXTs
RVUmd585JsH1HycbJaNAUpMwEP8vUjdq3EQ71qsDtHp/2hymAkfWdvCxfEaKWxtR
vwIDAQAB
-----END PUBLIC KEY-----
`,
  privateKey: `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7tWEGduXw80Xg
uQfhljYrAbWD4MvMc5exs2GSl9l/8qSB556itU55is9Q9awM/7hjm2VP5yJNReJ8
xEdL9thIqDDx1C+7p8j6PWKNmHUq9DrCaFwF0Xu95nEXp7XMW7es8PUbD0QZaOk0
5Wp+QWaSeH1jhQBl6Jqmy9AdwoOO8x4+Pn3HqcWZF/s49E9NaNWAUFhrAJpEeHYM
HkvbWpADGNfkTiBKDbx6z6fodMA+zhAoVEqUx8NgqZh3VNgXBWNEbGYDa6mUHjge
izI5dOxFVSZ3nzkmwfUfJxslo0BSkzAQ/y9SN2rcRDvWqwO0en/aHKYCR9Z28LF8
RopbG1G/AgMBAAECggEAIt0u/sDht42vymwDkzpPqFBCcxKzN6+2mqpbMpuiqbmb
JYesNsNfJoMKO5rN0IJEsLeBq0QeYmTbCtp39ZuNE32tzZTgIsYotZXmMq+A/6/q
JAa3JNuCVMSy97ZONX1JkcUVeWet+dw7CHid/YJPN2BKxcvDxanc46MSbhydS9T5
pq6AuERk9oUl5KHuDbDJosZpFudlm7rGIv452lRUtKNgV4tL2sTUMoRoFz0/Apt0
HdPRr2XQt+2EY6p83q+BzZTWo+AmQCqK40Da1Vv1/+PifFoT2Rm2ob4a8vgD75Hw
Nkt9c63YddL0WFyGRh9ssaprpwT2pZVIPuD8yUJLqQKBgQDkXIbQg15HhaDKKtNX
dV85JK7n3fg1T1g7G5G6vH3ASV1S4WmV0VauESyEM3+BgmYABo0Bu4Is5qSHMgob
5mnhe/GrglsJmB4vb02SoDkjJNhao8lBu76EvPZWq6GAegj7U/YuBaC6kzrk4/pc
iRdypnN5ldhHl1zHr1iEjMt6OQKBgQDSbUarMzcefewYJgjEns4TXFArDBzrnc6/
lk7StGDwIoyhoCuV9q/dSZV033xyvPxRAbfQ5M6tDw/Gripo4eQV0Y0i8z8p9lN7
3XuZmaiSUA0yn0HHGyWZV6YjNY/pGK00yT1LIrBHygV/d9cS5dKamhcIaMNv0fDP
lPt9VJqLtwKBgHPR9dJVfoC55oYC2HO4JNafo1IYQ2YOWwqHfg7+wKzAyONbTijd
JqBcN37Je7bcwwzqRaQGTQym4fVrzLK/1x20tiqtj6y7CTw3sFlYiAIqEs1N2qpL
JWK/UBU/MUcvHdUSjX5j/lQCjlE+y2EZatoMT+7vr+UHgNgKN9PqcN0JAoGBAI7P
dwytn5TkJR1mgsDefkGJfycX+3C1EyHXovtBTCDtccAnci0+1LA8RmChZFaCiEN6
BQSSpOmytSREA6hW1nMwWrcDmzShZptD/6SJMmzKQ4q9pui4NdZSNADlUxwBkVun
0B90FWtDYmPWM3Mx4rLmLQeaAjmbo/FdzSiMCK8VAoGAM8K2rfwxoWz2kv+8DocR
sb29GxgbU761OWqinBx3w6jx8AUJ0luhzqttv/OdQfMU+y6StOmP/01TkAtat/vr
hJ/AS/no69lTbk5/72DsfPH8gKgn4TE4zLNhrlUEjsTGaBBl91kOgKFxEFcg30sv
u2CoBDuhENvCvsSeIL1T/Yg=
-----END PRIVATE KEY-----
`
};

module.exports = { SIGNING_KEYS };
