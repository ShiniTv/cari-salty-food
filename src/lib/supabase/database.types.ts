export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          user_id: string;
          role: "gm" | "recepcion" | "cocina" | "mesero" | "repartidor" | "viewer";
          display_name: string | null;
          alcance_reparto: "local" | "externo";
          created_at: string;
        };
        Insert: {
          user_id: string;
          role?: "gm" | "recepcion" | "cocina" | "mesero" | "repartidor" | "viewer";
          display_name?: string | null;
          alcance_reparto?: "local" | "externo";
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
        Relationships: [];
      };
      repartidor_ubicaciones: {
        Row: {
          user_id: string;
          lat: number;
          lng: number;
          precision_m: number | null;
          heading: number | null;
          en_turno: boolean;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          lat: number;
          lng: number;
          precision_m?: number | null;
          heading?: number | null;
          en_turno?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["repartidor_ubicaciones"]["Insert"]>;
        Relationships: [];
      };
      mesas: {
        Row: {
          id: string;
          numero: number;
          etiqueta: string | null;
          zona: string;
          capacidad: number | null;
          activa: boolean;
          sort_order: number;
          qr_token: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          numero: number;
          etiqueta?: string | null;
          zona?: string;
          capacidad?: number | null;
          activa?: boolean;
          sort_order?: number;
          qr_token?: string;
        };
        Update: Partial<Database["public"]["Tables"]["mesas"]["Insert"]>;
        Relationships: [];
      };
      categorias: {
        Row: {
          id: string;
          nombre: string;
          orden: number;
          highlight: boolean | null;
        };
        Insert: {
          id: string;
          nombre: string;
          orden?: number;
          highlight?: boolean | null;
        };
        Update: Partial<Database["public"]["Tables"]["categorias"]["Insert"]>;
        Relationships: [];
      };
      items: {
        Row: {
          id: string;
          categoria: string;
          titulo: string;
          descripcion: string | null;
          imagen_url: string | null;
          precio: number;
          disponible: boolean;
          orden: number;
          destacado: boolean;
          nuevo: boolean;
          slug: string | null;
          alt_text: string | null;
          media_id: string | null;
          modificadores: unknown;
          stock: number | null;
          disponible_manual: boolean;
          updated_at: string;
        };
        Insert: {
          id: string;
          categoria: string;
          titulo: string;
          precio: number;
          stock?: number | null;
          disponible_manual?: boolean;
          descripcion?: string | null;
          imagen_url?: string | null;
          disponible?: boolean;
          orden?: number;
          destacado?: boolean;
          nuevo?: boolean;
          slug?: string | null;
          alt_text?: string | null;
          media_id?: string | null;
          modificadores?: unknown;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["items"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "items_media_id_fkey";
            columns: ["media_id"];
            isOneToOne: false;
            referencedRelation: "media_assets";
            referencedColumns: ["id"];
          },
        ];
      };
      pedidos: {
        Row: {
          id: string;
          codigo: string;
          items_json: Json;
          total_estimado: number;
          subtotal: number | null;
          descuento: number | null;
          descuento_pct: number | null;
          costo_envio: number | null;
          zona_id: string | null;
          total_bs: number | null;
          tasa_usd_ves: number | null;
          tasa_usdt_ves: number | null;
          metodo_pago_id: string | null;
          cupon_codigo: string | null;
          cupon_descuento: number;
          nombre_cliente: string | null;
          telefono: string | null;
          notas: string | null;
          tipo: string | null;
          direccion: string | null;
          estado: string;
          comprobante_url: string | null;
          comprobante_at: string | null;
          pago_referencia: string | null;
          motivo: string | null;
          ajuste_json: Json | null;
          canal: string;
          mesa: string | null;
          mesa_id: string | null;
          metodo_pago: string | null;
          atendido_por: string | null;
          preparacion_at: string | null;
          listo_at: string | null;
          pagado_at: string | null;
          repartidor_id: string | null;
          asignado_at: string | null;
          en_camino_at: string | null;
          entregado_at: string | null;
          cobrado_entrega_at: string | null;
          recall_at: string | null;
          recall_por: string | null;
          stock_reservado: boolean;
          cliente_id: string | null;
          lat: number | null;
          lng: number | null;
          referencia: string | null;
          retiro_tercero: boolean;
          reparto_modo: "local" | "externo" | null;
          created_at: string;
        };
        Insert: {
          items_json: Json;
          total_estimado: number;
          subtotal?: number | null;
          descuento?: number | null;
          descuento_pct?: number | null;
          costo_envio?: number | null;
          zona_id?: string | null;
          total_bs?: number | null;
          tasa_usd_ves?: number | null;
          tasa_usdt_ves?: number | null;
          metodo_pago_id?: string | null;
          cupon_codigo?: string | null;
          cupon_descuento?: number;
          codigo: string;
          nombre_cliente?: string | null;
          telefono?: string | null;
          notas?: string | null;
          tipo?: string | null;
          direccion?: string | null;
          estado?: string;
          comprobante_url?: string | null;
          comprobante_at?: string | null;
          pago_referencia?: string | null;
          motivo?: string | null;
          ajuste_json?: Json | null;
          canal?: string;
          mesa?: string | null;
          mesa_id?: string | null;
          metodo_pago?: string | null;
          atendido_por?: string | null;
          preparacion_at?: string | null;
          listo_at?: string | null;
          pagado_at?: string | null;
          repartidor_id?: string | null;
          asignado_at?: string | null;
          en_camino_at?: string | null;
          entregado_at?: string | null;
          cobrado_entrega_at?: string | null;
          recall_at?: string | null;
          recall_por?: string | null;
          stock_reservado?: boolean;
          cliente_id?: string | null;
          lat?: number | null;
          lng?: number | null;
          referencia?: string | null;
          retiro_tercero?: boolean;
          reparto_modo?: "local" | "externo" | null;
        };
        Update: Partial<Database["public"]["Tables"]["pedidos"]["Insert"]>;
        Relationships: [];
      };
      delivery_zonas: {
        Row: {
          id: string;
          nombre: string;
          costo_usd: number;
          activa: boolean;
          orden: number;
          created_at: string;
        };
        Insert: {
          id: string;
          nombre: string;
          costo_usd?: number;
          activa?: boolean;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["delivery_zonas"]["Insert"]>;
        Relationships: [];
      };
      exchange_rates: {
        Row: {
          id: string;
          moneda: string;
          tasa: number;
          fecha: string;
          fuente: string;
          created_at: string;
        };
        Insert: {
          moneda?: string;
          tasa: number;
          fecha: string;
          fuente?: string;
        };
        Update: Partial<Database["public"]["Tables"]["exchange_rates"]["Insert"]>;
        Relationships: [];
      };
      metodos_pago: {
        Row: {
          id: string;
          tipo: "pago_movil" | "transferencia" | "binance" | "zelle" | "efectivo_usd" | "efectivo_ves" | "otro";
          nombre: string;
          moneda: "VES" | "USD" | "USDT";
          datos_json: Json;
          instrucciones: string | null;
          activo: boolean;
          orden: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tipo: "pago_movil" | "transferencia" | "binance" | "zelle" | "efectivo_usd" | "efectivo_ves" | "otro";
          nombre: string;
          moneda: "VES" | "USD" | "USDT";
          datos_json?: Json;
          instrucciones?: string | null;
          activo?: boolean;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["metodos_pago"]["Insert"]>;
        Relationships: [];
      };
      caja_turnos: {
        Row: {
          id: string;
          abierto_por: string | null;
          abierto_por_nombre: string | null;
          cerrado_por: string | null;
          cerrado_por_nombre: string | null;
          abierto_at: string;
          cerrado_at: string | null;
          estado: "abierto" | "cerrado";
          fondo_usd: number;
          fondo_ves: number;
          esperado_json: Json;
          contado_json: Json;
          total_esperado_usd: number | null;
          total_contado_usd: number | null;
          diferencia_usd: number | null;
          tasa_bcv: number | null;
          notas: string | null;
        };
        Insert: {
          id?: string;
          abierto_por?: string | null;
          abierto_por_nombre?: string | null;
          cerrado_por?: string | null;
          cerrado_por_nombre?: string | null;
          abierto_at?: string;
          cerrado_at?: string | null;
          estado?: "abierto" | "cerrado";
          fondo_usd?: number;
          fondo_ves?: number;
          esperado_json?: Json;
          contado_json?: Json;
          total_esperado_usd?: number | null;
          total_contado_usd?: number | null;
          diferencia_usd?: number | null;
          tasa_bcv?: number | null;
          notas?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["caja_turnos"]["Insert"]>;
        Relationships: [];
      };
      caja_pin: {
        Row: {
          user_id: string;
          pin_hash: string;
          intentos: number;
          bloqueado_hasta: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          pin_hash: string;
          intentos?: number;
          bloqueado_hasta?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["caja_pin"]["Insert"]>;
        Relationships: [];
      };
      clientes: {
        Row: {
          id: string;
          telefono: string;
          nombre: string | null;
          notas: string | null;
          creado_at: string;
        };
        Insert: {
          id?: string;
          telefono: string;
          nombre?: string | null;
          notas?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["clientes"]["Insert"]>;
        Relationships: [];
      };
      combos: {
        Row: {
          id: string;
          titulo: string;
          descripcion: string | null;
          precio: number;
          categoria: string;
          imagen_url: string | null;
          disponible: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          titulo: string;
          descripcion?: string | null;
          precio: number;
          categoria: string;
          imagen_url?: string | null;
          disponible?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["combos"]["Insert"]>;
        Relationships: [];
      };
      combo_componentes: {
        Row: {
          combo_id: string;
          item_id: string;
          cantidad: number;
        };
        Insert: {
          combo_id: string;
          item_id: string;
          cantidad: number;
        };
        Update: Partial<Database["public"]["Tables"]["combo_componentes"]["Insert"]>;
        Relationships: [];
      };
      stock_movimientos: {
        Row: {
          id: string;
          item_id: string;
          delta: number;
          motivo: string;
          pedido_id: string | null;
          usuario_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          item_id: string;
          delta: number;
          motivo: string;
          pedido_id?: string | null;
          usuario_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["stock_movimientos"]["Insert"]>;
        Relationships: [];
      };
      caja_desbloqueo: {
        Row: {
          user_id: string;
          token_hash: string;
          expires_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          token_hash: string;
          expires_at: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["caja_desbloqueo"]["Insert"]>;
        Relationships: [];
      };
      site_content: {
        Row: {
          id: string;
          section_key: string;
          field_key: string;
          value_text: string | null;
          value_image_url: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          section_key: string;
          field_key: string;
          value_text?: string | null;
          value_image_url?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["site_content"]["Insert"]>;
        Relationships: [];
      };
      media_assets: {
        Row: {
          id: string;
          path: string;
          public_url: string;
          kind: "image" | "video";
          alt: string | null;
          width: number | null;
          height: number | null;
          bytes: number | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          path: string;
          public_url: string;
          kind: "image" | "video";
          alt?: string | null;
          width?: number | null;
          height?: number | null;
          bytes?: number | null;
          created_by?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["media_assets"]["Insert"]>;
        Relationships: [];
      };
      promotions: {
        Row: {
          id: string;
          titulo: string;
          copy: string | null;
          imagen_url: string | null;
          media_id: string | null;
          descuento_pct: number | null;
          banner: boolean;
          activo: boolean;
          starts_at: string | null;
          ends_at: string | null;
          orden: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          titulo: string;
          copy?: string | null;
          imagen_url?: string | null;
          media_id?: string | null;
          descuento_pct?: number | null;
          banner?: boolean;
          activo?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
          orden?: number;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["promotions"]["Insert"]>;
        Relationships: [];
      };
      resenas: {
        Row: {
          id: string;
          autor: string;
          texto: string;
          estrellas: number;
          destacado: boolean;
          activo: boolean;
          creado_por: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          autor: string;
          texto: string;
          estrellas?: number;
          destacado?: boolean;
          activo?: boolean;
          creado_por?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["resenas"]["Insert"]>;
        Relationships: [];
      };
      categorias_gasto: {
        Row: {
          id: string;
          nombre: string;
          orden: number;
          activa: boolean;
        };
        Insert: {
          id: string;
          nombre: string;
          orden?: number;
          activa?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["categorias_gasto"]["Insert"]>;
        Relationships: [];
      };
      proveedores: {
        Row: {
          id: string;
          nombre: string;
          telefono: string | null;
          nota: string | null;
          activo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          nombre: string;
          telefono?: string | null;
          nota?: string | null;
          activo?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["proveedores"]["Insert"]>;
        Relationships: [];
      };
      facturas_compra: {
        Row: {
          id: string;
          proveedor_id: string;
          numero: string;
          fecha: string;
          vencimiento: string | null;
          categoria_id: string;
          moneda: "USD" | "VES";
          monto: number;
          tasa: number | null;
          monto_usd: number;
          estado: "pendiente" | "parcial" | "pagada" | "anulada";
          notas: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          proveedor_id: string;
          numero: string;
          fecha: string;
          vencimiento?: string | null;
          categoria_id: string;
          moneda: "USD" | "VES";
          monto: number;
          tasa?: number | null;
          monto_usd: number;
          estado?: "pendiente" | "parcial" | "pagada" | "anulada";
          notas?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["facturas_compra"]["Insert"]>;
        Relationships: [];
      };
      gastos: {
        Row: {
          id: string;
          fecha: string;
          categoria_id: string;
          concepto: string;
          moneda: "USD" | "VES";
          monto: number;
          tasa: number | null;
          monto_usd: number;
          metodo_pago: string;
          referencia: string | null;
          proveedor_id: string | null;
          factura_id: string | null;
          anulado: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          fecha: string;
          categoria_id: string;
          concepto: string;
          moneda: "USD" | "VES";
          monto: number;
          tasa?: number | null;
          monto_usd: number;
          metodo_pago: string;
          referencia?: string | null;
          proveedor_id?: string | null;
          factura_id?: string | null;
          anulado?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["gastos"]["Insert"]>;
        Relationships: [];
      };
      cupones: {
        Row: {
          id: string;
          codigo: string;
          descripcion: string | null;
          tipo: "pct" | "fijo";
          valor: number;
          minimo_usd: number;
          max_usos: number | null;
          usos_actuales: number;
          activo: boolean;
          starts_at: string | null;
          ends_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          codigo: string;
          descripcion?: string | null;
          tipo: "pct" | "fijo";
          valor: number;
          minimo_usd?: number;
          max_usos?: number | null;
          usos_actuales?: number;
          activo?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["cupones"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      redeem_cupon: {
        Args: { p_cupon_id: string };
        Returns: boolean;
      };
      release_cupon: {
        Args: { p_cupon_id: string };
        Returns: undefined;
      };
      claim_reparto_pedido: {
        Args: { p_pedido_id: string; p_repartidor_id: string; p_max_activos?: number };
        Returns: Array<{ ok: boolean; reason: string; codigo: string | null }>;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
