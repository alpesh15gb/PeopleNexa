import ipaddress
import json
import subprocess


def output(*args):
    return subprocess.check_output(args, text=True, timeout=20)


def used_ipv4_subnets():
    routes = json.loads(output("ip", "-j", "-4", "route", "show", "table", "all"))
    for item in routes:
        destination = item["dst"]
        if destination not in ("default", "0.0.0.0/0"):
            yield ipaddress.IPv4Network(destination, strict=False)

    ids = output("docker", "network", "ls", "--quiet").split()
    if ids:
        for network in json.loads(output("docker", "network", "inspect", *ids)):
            for config in network["IPAM"].get("Config") or []:
                if config.get("Subnet"):
                    subnet = ipaddress.ip_network(config["Subnet"], strict=False)
                    if subnet.version == 4 and subnet.prefixlen:
                        yield subnet


def choose_subnet(used):
    for block in ("10.231.0.0/16", "172.30.0.0/15", "192.168.240.0/20", "10.0.0.0/8"):
        pool = ipaddress.IPv4Network(block)
        for candidate in pool.subnets(new_prefix=27):
            if all(not candidate.overlaps(other) for other in used):
                return candidate
    raise SystemExit("Could not find a free private subnet for People Nexa.")


if __name__ == "__main__":
    print(choose_subnet(tuple(used_ipv4_subnets())))
