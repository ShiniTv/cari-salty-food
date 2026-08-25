-- Indexes for GM PedidosDesk: order by created_at, filter by estado
CREATE INDEX IF NOT EXISTS pedidos_created_at_idx ON public.pedidos (created_at DESC);
CREATE INDEX IF NOT EXISTS pedidos_estado_created_at_idx ON public.pedidos (estado, created_at DESC);
