-- Bot de WhatsApp: cada mensaje guarda el teléfono de la conversación.
-- Antes solo los entrantes llevaban «tel:<número>» en wsp_autor; las respuestas
-- del bot previas a crear el cliente quedaban sin forma de encontrarlas, así que
-- ni el panel del CRM ni el propio bot (su historial) las veían.
alter table crm_interacciones add column if not exists wsp_telefono text;
create index if not exists crm_interacciones_wsp_telefono_idx on crm_interacciones (wsp_telefono) where wsp_telefono is not null;

-- Rellena lo ya guardado: entrantes por el prefijo tel:, y las salientes del bot
-- por la conversación a la que pertenece el cliente (o por la única sin cliente).
update crm_interacciones set wsp_telefono = substring(wsp_autor from 5)
 where tipo = 'whatsapp' and wsp_telefono is null and wsp_autor like 'tel:%';
update crm_interacciones i set wsp_telefono = c.telefono
  from wsp_conversaciones c
 where i.tipo = 'whatsapp' and i.wsp_telefono is null and i.cliente_id is not null and i.cliente_id = c.cliente_id;
-- Salientes sin cliente: si hay una sola conversación sin cliente, son de ella.
update crm_interacciones i set wsp_telefono = (select telefono from wsp_conversaciones where cliente_id is null)
 where i.tipo = 'whatsapp' and i.wsp_telefono is null and i.cliente_id is null
   and (select count(*) from wsp_conversaciones where cliente_id is null) = 1;

select count(*) filter (where wsp_telefono is null) as sin_telefono, count(*) as total from crm_interacciones where tipo = 'whatsapp';
