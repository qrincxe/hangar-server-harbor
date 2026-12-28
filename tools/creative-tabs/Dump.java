// Writes tabs.json: every creative-menu category of the official Minecraft server jar, in the game's order,
// with each item's English name. Run with the server's bundled jar and libraries on the classpath
// (unzip server.jar, then META-INF/versions/<v>/server-<v>.jar and META-INF/libraries/**), on the Java
// version that release needs. src/lib/creative-tabs.json keeps the categories; src/lib/item-names.json
// keeps only the names that differ from the ID in title case.
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.data.registries.VanillaRegistries;
import net.minecraft.world.flag.FeatureFlags;
import net.minecraft.world.item.*;
import java.util.*;
public class Dump {
  static String q(String s){ return "\"" + s.replace("\\","\\\\").replace("\"","\\\"") + "\""; }
  public static void main(String[] a) throws Exception {
    SharedConstants.tryDetectVersion();
    Bootstrap.bootStrap();
    var repo = net.minecraft.server.packs.repository.ServerPacksSource.createVanillaTrustedRepository();
    var cfg = new net.minecraft.server.WorldLoader.InitConfig(new net.minecraft.server.WorldLoader.PackConfig(repo, net.minecraft.world.level.WorldDataConfiguration.DEFAULT, false, true), net.minecraft.commands.Commands.CommandSelection.DEDICATED, net.minecraft.server.permissions.PermissionSet.NO_PERMISSIONS);
    var pool = java.util.concurrent.Executors.newFixedThreadPool(4);
    net.minecraft.core.HolderLookup.Provider reg = net.minecraft.server.WorldLoader.<Object, net.minecraft.core.HolderLookup.Provider>load(cfg, ctx -> new net.minecraft.server.WorldLoader.DataLoadOutput<Object>("x", ctx.datapackDimensions()), (rm, res, layers, d) -> { res.updateComponentsAndStaticRegistryTags(); return layers.compositeAccess(); }, pool, pool).get();
    CreativeModeTabs.tryRebuildTabContents(FeatureFlags.DEFAULT_FLAGS, true, reg);
    StringBuilder sb = new StringBuilder("{\"version\":" + q(SharedConstants.getCurrentVersion().name()) + ",\"tabs\":[");
    Map<String,String> names = new LinkedHashMap<>();
    boolean first = true;
    for (var e : BuiltInRegistries.CREATIVE_MODE_TAB.entrySet()) {
      CreativeModeTab t = e.getValue();
      LinkedHashSet<String> ids = new LinkedHashSet<>();
      for (ItemStack s : t.getDisplayItems()) {
        String id = BuiltInRegistries.ITEM.getKey(s.getItem()).getPath();
        ids.add(id);
        names.putIfAbsent(id, new ItemStack(s.getItem()).getHoverName().getString());
      }
      if (!first) sb.append(","); first = false;
      sb.append("{\"key\":" + q(e.getKey().identifier().getPath()) + ",\"name\":" + q(t.getDisplayName().getString()) + ",\"type\":" + q(t.getType().name()) + ",\"row\":" + q(t.row().name()) + ",\"column\":" + t.column() + ",\"icon\":" + q(BuiltInRegistries.ITEM.getKey(t.getIconItem().getItem()).getPath()) + ",\"items\":[");
      sb.append(String.join(",", ids.stream().map(Dump::q).toList())).append("]}");
    }
    sb.append("],\"names\":{");
    first = true;
    for (var n : names.entrySet()) { if (!first) sb.append(","); first=false; sb.append(q(n.getKey())+":"+q(n.getValue())); }
    sb.append("}}");
    java.nio.file.Files.writeString(java.nio.file.Path.of("tabs.json"), sb.toString()); System.exit(0);
  }
}
